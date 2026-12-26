import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { serveCore } from '../support/ffmpeg-core'

const clip = (name: string, source = 'sample.mts') => ({
  name,
  mimeType: '',
  buffer: readFileSync(`tests/fixtures/${source}`),
})
const corrupt = { name: 'broken.mts', mimeType: '', buffer: Buffer.alloc(4096, 0x47) }
type Upload = ReturnType<typeof clip>

const choose = (page: Page, ...files: Upload[]) =>
  page.locator('input[type=file]').first().setInputFiles(files)
const rows = (page: Page) => page.getByRole('list', { name: 'Files to convert' }).locator('li')
const row = (page: Page, name: string) => rows(page).filter({ hasText: name })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
/** Engine loading and converting take longer than the usual wait. */
const SLOW = { timeout: 90_000 }

/** Changes settings in the side panel, or in the sheet on a phone. */
async function inSettings(page: Page, change: () => Promise<unknown>) {
  // The taskbar, and with it the button, only appears once the files are listed.
  await expect(rows(page).first()).toBeVisible()
  const open = button(page, 'Settings')
  const phone = await open.isVisible()
  if (phone) await open.click()
  await change()
  if (phone) await button(page, 'Done').click()
}

const advanced = (page: Page) => page.locator('summary', { hasText: 'Advanced' }).click()

/** Saves a finished file and says where it is. */
async function save(page: Page, name: string): Promise<string> {
  const event = page.waitForEvent('download')
  await button(page, `Save ${name}`).click()
  const download = await event
  expect(download.suggestedFilename()).toBe(name)
  return download.path()
}

interface Stream {
  codec_type: string
  codec_name: string
  width?: number
  height?: number
  field_order?: string
  nb_read_frames?: string
}

/** What desktop ffprobe sees in a file, counting every frame. */
function probe(path: string): { video: Stream; audio?: Stream; format: string } {
  let out: string
  try {
    out = execFileSync(
      'ffprobe',
      ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', path],
      { encoding: 'utf8' },
    )
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    throw new Error('These tests check outputs with desktop ffprobe: brew install ffmpeg')
  }
  const { streams, format } = JSON.parse(out) as {
    streams: Stream[]
    format: { format_name: string }
  }
  return {
    video: streams.find((s) => s.codec_type === 'video')!,
    audio: streams.find((s) => s.codec_type === 'audio'),
    format: format.format_name,
  }
}

/** The top-level boxes of an MP4 or MOV, in order, and the brand it declares. */
function boxes(path: string) {
  const data = readFileSync(path)
  const names: string[] = []
  for (let at = 0; at + 8 <= data.length;) {
    let size = data.readUInt32BE(at)
    if (size === 1) size = Number(data.readBigUInt64BE(at + 8))
    names.push(data.toString('latin1', at + 4, at + 8))
    if (size < 8) break
    at += size
  }
  return { names, brand: data.toString('latin1', 8, 12) }
}

let problems: string[]
test.beforeEach(async ({ page, context }) => {
  await serveCore(context)
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
})
test.afterEach(() => expect(problems).toEqual([]))

for (const format of ['MP4', 'MOV'] as const)
  test(`camera clips become ${format} by copying the picture`, async ({ page }) => {
    test.slow()
    const ext = format.toLowerCase()
    await page.goto('/video')
    await choose(page, clip('sample.mts'), clip('sample-188.mts', 'sample-188.mts'))
    // MP4 is the default, so only MOV is chosen.
    if (format === 'MOV')
      await inSettings(page, () => page.getByRole('radio', { name: 'MOV' }).check())
    for (const name of ['sample.mts', 'sample-188.mts'])
      await expect(row(page, name)).toContainText('Fast copy', SLOW)
    await expect(page.getByText('Looks combed on motion?')).toHaveCount(1)
    await expect(page.getByText(/PRIVATE\/AVCHD/)).toBeVisible()
    await button(page, 'Convert 2 files').click()
    await expect(button(page, 'Convert again')).toBeVisible(SLOW)

    for (const base of ['sample', 'sample-188']) {
      const path = await save(page, `${base}.${ext}`)
      const { video, audio } = probe(path)
      expect(video).toMatchObject({
        codec_name: 'h264',
        width: 1920,
        height: 1080,
        nb_read_frames: '75',
      })
      expect(audio?.codec_name).toBe('aac')
      const { names, brand } = boxes(path)
      expect(names.indexOf('moov')).toBeGreaterThan(-1)
      expect(names.indexOf('moov')).toBeLessThan(names.indexOf('mdat'))
      expect(brand === 'qt  ').toBe(format === 'MOV')
    }
  })

test('720p and Deinterlace re-encode', async ({ page }) => {
  test.slow()
  await page.goto('/video')
  await choose(page, clip('a.mts'))
  await expect(row(page, 'a.mts')).toContainText('Fast copy', SLOW)

  await inSettings(page, () => page.getByRole('radio', { name: '720p' }).check())
  await expect(row(page, 'a.mts')).toContainText('Re-encode')
  await button(page, 'Convert 1 file').click()
  await expect(button(page, 'Save a.mp4')).toBeVisible(SLOW)
  expect(probe(await save(page, 'a.mp4')).video).toMatchObject({ width: 1280, height: 720 })

  await inSettings(page, async () => {
    await page.getByRole('radio', { name: 'Fast, keep quality' }).check()
    await advanced(page)
    await page.getByRole('checkbox', { name: 'Deinterlace' }).check()
  })
  await expect(row(page, 'a.mts')).toContainText('Re-encode')
  await button(page, 'Convert again').click()
  await expect(button(page, 'Convert again')).toBeVisible(SLOW)
  expect(probe(await save(page, 'a.mp4')).video).toMatchObject({
    width: 1920,
    height: 1080,
    field_order: 'progressive',
  })
})

test('GIF is one choice, and an untouched or reset quality keeps the fast copy', async ({
  page,
}) => {
  await page.goto('/video')
  await choose(page, clip('a.mts'))
  await expect(row(page, 'a.mts')).toContainText('Fast copy', SLOW)
  await inSettings(page, async () => {
    const radio = (name: string) => page.getByRole('radio', { name, exact: true })
    await radio('GIF').first().check()
    await expect(radio('GIF')).toHaveCount(2)
    await expect(radio('GIF').last()).toBeChecked()
    await radio('720p').check()
    await expect(radio('MP4')).toBeChecked()
    await radio('GIF').last().check()
    await expect(radio('GIF').first()).toBeChecked()
    await radio('MKV').check()
    await expect(radio('Fast, keep quality')).toBeChecked()
    await advanced(page)
    await page.getByRole('slider', { name: 'Quality' }).press('ArrowRight')
  })
  await expect(row(page, 'a.mts')).toContainText('Re-encode')
  await inSettings(page, () => button(page, "Use the preset's quality").click())
  await expect(row(page, 'a.mts')).toContainText('Fast copy')
})

test('trim times are read or refused', async ({ page }) => {
  await page.goto('/video')
  await choose(page, clip('a.mts'))
  await inSettings(page, async () => {
    await advanced(page)
    await expect(page.getByText('The cut may move by up to a second.')).toBeVisible()
    await page.getByRole('textbox', { name: 'Trim start' }).fill('0:0x')
    await expect(page.getByText(/Can't read that time/)).toBeVisible()
    await page.getByRole('textbox', { name: 'Trim start' }).fill('1:15')
    await expect(page.getByText(/Can't read that time/)).toHaveCount(0)
  })
})

test('a cancelled clip is followed by one that converts', async ({ page }) => {
  test.slow()
  await page.goto('/video')
  await choose(page, clip('a.mts'), clip('b.mts'))
  await inSettings(page, () => page.getByRole('radio', { name: 'Smaller file' }).check())
  await button(page, 'Convert 2 files').click()
  await expect(row(page, 'a.mts')).toContainText(/Converting \d+%/, SLOW)
  await button(page, 'Cancel a.mts').click()
  await expect(row(page, 'a.mts')).toContainText('Waiting')
  await expect(button(page, 'Save b.mp4')).toBeVisible(SLOW)
  expect(probe(await save(page, 'b.mp4')).video.codec_name).toBe('h264')
})

test('a corrupt file fails plainly and the batch goes on', async ({ page }) => {
  test.slow()
  await page.goto('/video')
  await choose(page, corrupt, clip('b.mts'))
  await button(page, 'Convert 2 files').click()
  await expect(row(page, 'broken.mts')).toContainText("This file couldn't be read.", SLOW)
  await expect(button(page, 'Save b.mp4')).toBeVisible(SLOW)
})

test('the tray says how the engine runs, and explains Slow mode', async ({ page }, info) => {
  await page.goto('/video')
  await choose(page, clip('a.mts'))
  const tray = page.getByTestId('taskbar')
  if (info.project.name !== 'no-isolation') {
    await expect(tray).toContainText('Fast mode', SLOW)
    return
  }
  const slow = button(page, 'Slow mode')
  await expect(slow).toBeVisible(SLOW)
  await expect(tray.getByText(/one processor core/)).toBeHidden()
  await slow.press('Enter')
  await expect(tray.getByText(/one processor core/)).toBeVisible()
  await slow.press('Escape')
  await expect(tray.getByText(/one processor core/)).toBeHidden()
  await button(page, 'Convert 1 file').click()
  await expect(button(page, 'Save a.mp4')).toBeVisible(SLOW)
  expect(probe(await save(page, 'a.mp4')).video.codec_name).toBe('h264')
})

test('a 3 GB clip is warned about before anything starts', async ({ page }) => {
  test.slow()
  // Only the size is faked: the bytes are the small clip's.
  await page.addInitScript(() => {
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!
    Object.defineProperty(File.prototype, 'size', {
      get(this: File) {
        return this.name.startsWith('huge') ? 3e9 : (size.get!.call(this) as number)
      },
    })
  })
  await page.goto('/video')
  await choose(page, clip('huge.mts'))
  await expect(row(page, 'huge.mts')).toContainText('3.0 GB')
  const warning = page.getByRole('dialog')
  await button(page, 'Convert 1 file').click()
  await expect(warning).toContainText('too large')
  await warning.getByRole('button', { name: 'Cancel' }).click()
  await expect(warning).toBeHidden()
  await expect(row(page, 'huge.mts')).toContainText('Waiting')
  await expect(button(page, 'Convert 1 file')).toBeVisible()

  await button(page, 'Convert 1 file').click()
  await warning.getByRole('button', { name: 'Try anyway' }).click()
  await expect(button(page, 'Save huge.mp4')).toBeVisible(SLOW)
})

test('one video of three can have settings of its own', async ({ page }) => {
  test.slow()
  await page.goto('/video')
  await choose(page, clip('a.mts'), clip('b.mts'), clip('c.mts'))
  await button(page, 'Customise this file: b.mts').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: 'MOV' }).check()
  await dialog.getByRole('button', { name: 'Use these settings' }).click()
  await expect(dialog).toBeHidden()
  await expect(row(page, 'b.mts')).toContainText('Custom settings')
  await expect(row(page, 'a.mts')).not.toContainText('Custom settings')
  await button(page, 'Convert 3 files').click()
  await expect(button(page, 'Convert again')).toBeVisible(SLOW)
  for (const name of ['a.mp4', 'b.mov', 'c.mp4'])
    await expect(button(page, `Save ${name}`)).toBeVisible()

  // Batch changes leave the customised file alone, and undoing it brings it back in line.
  await inSettings(page, () => page.getByRole('radio', { name: 'MKV' }).check())
  await expect(button(page, 'Save b.mov')).toBeVisible()
  await button(page, 'Use batch settings: b.mts').click()
  await expect(row(page, 'b.mts')).toContainText('Waiting')
  await expect(row(page, 'b.mts')).not.toContainText('Custom settings')

  // A finished file that is customised goes back to waiting.
  await button(page, 'Customise this file: a.mts').click()
  await dialog.getByRole('button', { name: 'Use these settings' }).click()
  await expect(row(page, 'a.mts')).toContainText('Waiting')
  await expect(button(page, 'Save a.mp4')).toHaveCount(0)
})

test('one picture of three can have settings of its own', async ({ page }) => {
  await page.goto('/pictures')
  const photo = (name: string) => clip(name, 'photo.heic')
  await choose(page, photo('a.heic'), photo('b.heic'), photo('c.heic'))
  await button(page, 'Customise this file: b.heic').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: 'PNG' }).check()
  await dialog.getByRole('button', { name: 'Use these settings' }).click()
  await expect(row(page, 'b.heic')).toContainText('Custom settings')
  await button(page, 'Convert 3 files').click()
  for (const name of ['a.jpg', 'b.png', 'c.jpg'])
    await expect(button(page, `Save ${name}`)).toBeVisible()
})

test('Home asks for nothing from the video engine', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (r) => requested.push(r.url()))
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const engine = /cdn\.jsdelivr|ffmpeg|client|\.wasm|VideoPage/i
  expect(requested.filter((url) => engine.test(url))).toEqual([])
  // The pattern does match what Video loads.
  await page
    .getByRole('main')
    .getByRole('link', { name: /^Videos/ })
    .click()
  await expect
    .poll(() => requested.filter((url) => /cdn\.jsdelivr/.test(url)).length, SLOW)
    .toBeGreaterThan(0)
})
