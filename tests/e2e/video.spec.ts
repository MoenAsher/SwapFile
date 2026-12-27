import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '../support/test'
import { SAFARI_CRASH } from '../support/known-issues'
import { serveCore } from '../support/ffmpeg-core'
import { isNoise } from '../support/noise'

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

/** Runs desktop ffmpeg or ffprobe and returns what it printed. */
function desktop(tool: 'ffmpeg' | 'ffprobe', args: string[]): string {
  try {
    const run = spawnSync(tool, args, { encoding: 'utf8' })
    if (run.error) throw run.error
    if (run.status !== 0) throw new Error(run.stderr)
    // The filters report on stderr.
    return run.stdout + run.stderr
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    throw new Error(`These tests check outputs with desktop ${tool}: brew install ffmpeg`)
  }
}

/** A fingerprint of every decoded frame: equal only when the picture was copied untouched. */
const pictureHash = (path: string) =>
  desktop('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:v', '-f', 'md5', '-']).trim()

/** How many frames ffmpeg's idet filter judges combed, and how many whole. */
function combing(path: string) {
  const report = desktop('ffmpeg', ['-i', path, '-an', '-vf', 'idet', '-f', 'null', '-'])
  const counts = /Multi frame detection: TFF:\s*(\d+) BFF:\s*(\d+) Progressive:\s*(\d+)/g
  const [, top, bottom, whole] = [...report.matchAll(counts)].at(-1)!
  return { combed: Number(top) + Number(bottom), progressive: Number(whole) }
}

/** What desktop ffprobe sees in a file, counting every frame. */
function probe(path: string): { video: Stream; audio?: Stream; format: string } {
  const out = desktop('ffprobe', [
    ...['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json'],
    path,
  ])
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
    if (m.type() === 'error' && !isNoise(m.text())) problems.push(m.text())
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
      // The source and the output decode to the very same pictures.
      expect(pictureHash(path)).toBe(pictureHash(`tests/fixtures/${base}.mts`))
      const { names, brand } = boxes(path)
      expect(names.indexOf('moov')).toBeGreaterThan(-1)
      expect(names.indexOf('moov')).toBeLessThan(names.indexOf('mdat'))
      expect(brand === 'qt  ').toBe(format === 'MOV')
    }
  })

/** Makes the page take any file called "huge..." for 3 GB. Its bytes stay the small clip's. */
const fakeHugeFiles = (page: Page) =>
  page.addInitScript(() => {
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!
    Object.defineProperty(File.prototype, 'size', {
      get(this: File) {
        return this.name.startsWith('huge') ? 3e9 : (size.get!.call(this) as number)
      },
    })
  })

test('Deinterlace takes the combing out', { tag: SAFARI_CRASH }, async ({ page }) => {
  test.slow()
  const source = 'tests/fixtures/combed.mts'
  expect(combing(source).combed).toBeGreaterThan(20)
  await page.goto('/video')
  await choose(page, clip('combed.mts', 'combed.mts'))
  await expect(row(page, 'combed.mts')).toContainText('Fast copy', SLOW)
  await inSettings(page, async () => {
    await advanced(page)
    await page.getByRole('checkbox', { name: 'Deinterlace' }).check()
  })
  await button(page, 'Convert 1 file').click()
  await expect(button(page, 'Save combed.mp4')).toBeVisible(SLOW)
  const { combed, progressive } = combing(await save(page, 'combed.mp4'))
  expect(combed).toBe(0)
  expect(progressive).toBeGreaterThan(20)
})

test(
  'a row says how its file is being converted, not what the settings say now',
  { tag: SAFARI_CRASH },
  async ({ page }) => {
    test.slow()
    await page.goto('/video')
    await choose(page, clip('a.mts'), clip('b.mts'))
    const preset = (name: string) =>
      inSettings(page, () => page.getByRole('radio', { name }).check())
    await preset('Smaller file')
    await expect(row(page, 'b.mts')).toContainText('Re-encode', SLOW)
    await button(page, 'Convert 2 files').click()
    await expect(row(page, 'a.mts')).toContainText('Converting', SLOW)
    await preset('Fast, keep quality')
    await expect(row(page, 'a.mts')).toContainText('Re-encode')
    await expect(row(page, 'a.mts')).not.toContainText('Fast copy')
    await expect(button(page, 'Convert again')).toBeVisible(SLOW)
    await expect(row(page, 'a.mts')).toContainText('Re-encode')
    await expect(row(page, 'a.mts')).not.toContainText('Fast copy')

    // A file still waiting keeps following the settings.
    await choose(page, clip('c.mts'))
    await expect(row(page, 'c.mts')).toContainText('Fast copy', SLOW)
    await preset('720p')
    await expect(row(page, 'c.mts')).toContainText('Re-encode')
  },
)

test(
  'a cut that had to be re-encoded does not call itself a fast copy',
  { tag: SAFARI_CRASH },
  async ({ page }) => {
    test.slow()
    await page.goto('/video')
    await choose(page, clip('a.mts'))
    await expect(row(page, 'a.mts')).toContainText('Fast copy', SLOW)
    await inSettings(page, async () => {
      await advanced(page)
      await page.getByRole('textbox', { name: 'Trim start' }).fill('1')
    })
    await button(page, 'Convert 1 file').click()
    await expect(button(page, 'Save a.mp4')).toBeVisible(SLOW)
    await expect(row(page, 'a.mts')).toContainText("can't be cut without it")
    await expect(row(page, 'a.mts')).not.toContainText('Fast copy')
  },
)

test(
  'a large file added during a run is asked about before it can start',
  { tag: SAFARI_CRASH },
  async ({ page }) => {
    test.slow()
    await fakeHugeFiles(page)
    await page.goto('/video')
    await choose(page, clip('a.mts'), clip('b.mts'), clip('c.mts'))
    await inSettings(page, () => page.getByRole('radio', { name: 'Smaller file' }).check())
    await button(page, 'Convert 3 files').click()
    await expect(row(page, 'a.mts')).toContainText('Converting', SLOW)

    const warning = page.getByRole('dialog')
    await choose(page, clip('huge.mts'))
    await expect(warning).toContainText('too large')
    await warning.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('status')).toHaveText('1 file not added.')
    await expect(rows(page)).toHaveCount(3)

    await choose(page, clip('huge.mts'))
    await expect(warning).toBeVisible()
    // The run goes on while the question is open.
    await expect(row(page, 'a.mts')).toContainText('Done', SLOW)
    await warning.getByRole('button', { name: 'Try anyway' }).click()
    await expect(rows(page)).toHaveCount(4)
    await expect(button(page, 'Save huge.mp4')).toBeVisible(SLOW)

    // Once was enough.
    await button(page, 'Convert again').click()
    await expect(button(page, 'Cancel')).toBeVisible()
    await expect(warning).toHaveCount(0)
  },
)

for (const [route, name, source, out] of [
  ['/video', 'a.mts', 'sample.mts', 'a.mp4'],
  ['/pictures', 'a.heic', 'photo.heic', 'a.jpg'],
] as const)
  test(`Customise on ${route} closes for good when its file starts converting`, async ({
    page,
  }) => {
    test.slow()
    await page.goto(route)
    await choose(page, clip(name, source))
    await button(page, `Customise this file: ${name}`).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    // The dialog is modal, so only a script can start the run behind it.
    await page.locator('.start-button').evaluate((el: HTMLElement) => el.click())
    await expect(dialog).toHaveCount(0)
    // The row's own button: Cancel while converting, Remove afterwards.
    await expect(row(page, name).getByRole('button').first()).toBeFocused()
    await expect(button(page, `Save ${out}`)).toBeVisible(SLOW)
    await expect(dialog).toHaveCount(0)
  })

test('the list stays still while files are looked into', async ({ page }) => {
  await page.goto('/video')
  await choose(page, clip('first.mts'))
  await expect(row(page, 'first.mts')).toContainText('Fast copy', SLOW)
  await button(page, 'Clear list').click()

  // Every place "Clear list" has been, frame by frame, and what else has shown.
  await page.evaluate(() => {
    const seen = { places: new Set<number>(), engine: new Set<string>(), hints: 0 }
    Object.assign(window, { seen })
    const look = () => {
      const clear = [...document.querySelectorAll('button')].find(
        (b) => b.textContent === 'Clear list',
      )
      if (clear) seen.places.add(Math.round(clear.getBoundingClientRect().top + scrollY))
      const engine = [...document.querySelectorAll('section')].find(
        (s) => s.querySelector('h2')?.textContent === 'Video engine',
      )
      seen.engine.add(engine?.querySelector('p')?.textContent ?? 'none')
      if (document.body.textContent!.includes('Looks combed')) seen.hints++
      requestAnimationFrame(look)
    }
    look()
  })
  const seen = () =>
    page.evaluate(() => {
      const { places, engine, hints } = (window as never)['seen'] as {
        places: Set<number>
        engine: Set<string>
        hints: number
      }
      return { places: places.size, engine: [...engine], hinted: hints > 0 }
    })
  const whole = (name: string) => clip(name, 'progressive.mts')
  await choose(page, whole('a.mts'), whole('b.mts'), whole('c.mts'))
  await expect(rows(page).filter({ hasText: 'Fast copy' })).toHaveCount(3, SLOW)
  expect(await seen()).toEqual({ places: 1, engine: ['Ready'], hinted: false })

  // The hint turns up only once a clip proves interlaced, and moves nothing.
  await button(page, 'Clear list').click()
  await choose(page, whole('a.mts'), clip('b.mts'), clip('c.mts'))
  await expect(page.getByText('Looks combed on motion?')).toBeVisible(SLOW)
  await expect(rows(page).filter({ hasText: 'Fast copy' })).toHaveCount(3, SLOW)
  expect(await seen()).toEqual({ places: 1, engine: ['Ready'], hinted: true })

  // Removed in the same moment it appears, so while it is being looked into.
  await page.evaluate(() => {
    new MutationObserver((_, observer) => {
      const remove = document.querySelector<HTMLElement>('[aria-label="Remove gone.mts"]')
      if (!remove) return
      observer.disconnect()
      setTimeout(() => remove.click(), 5)
    }).observe(document.body, { childList: true, subtree: true })
  })
  await button(page, 'Clear list').click()
  await choose(page, clip('gone.mts'), clip('kept.mts'))
  await expect(row(page, 'kept.mts')).toContainText('Fast copy', SLOW)
  await expect(rows(page)).toHaveCount(1)
  // The engine wasn't restarted for it.
  expect((await seen()).engine).toEqual(['Ready'])
})

test('thumbnails let go of their files without errors', async ({ page }) => {
  test.slow()
  await page.goto('/video')
  const four = ['a', 'b', 'c', 'd'].map((n) => clip(`${n}.mp4`, 'clip.mp4'))
  for (let round = 0; round < 30; round++) {
    await choose(page, ...four)
    await expect(rows(page)).toHaveCount(4)
    await button(page, 'Clear list').click()
    await expect(rows(page)).toHaveCount(0)
  }
  // Long enough for the last thumbnails' files to be released.
  await page.waitForTimeout(3500)
})

for (const files of [1, 4])
  test(`Clear list works while the engine finishes loading, ${files} listed`, async ({
    page,
    context,
  }) => {
    let finish = () => {}
    const held = new Promise<void>((resolve) => (finish = resolve))
    await context.route('https://cdn.jsdelivr.net/**/*.wasm', async (route) => {
      await held
      await route.fallback()
    })
    await page.goto('/video')
    await choose(page, ...Array.from({ length: files }, (_, i) => clip(`${i}.mp4`, 'clip.mp4')))
    await expect(rows(page)).toHaveCount(files)
    const engine = page.getByRole('region', { name: 'Video engine' })
    await expect(engine.getByText(/^Loading video engine/)).toBeVisible()

    // The download ends with the finger already down.
    const clear = button(page, 'Clear list')
    await clear.scrollIntoViewIfNeeded()
    await clear.hover()
    const before = (await clear.boundingBox())!.y
    await page.mouse.down()
    finish()
    await expect(engine.getByText('Ready', { exact: true })).toBeVisible(SLOW)
    // Every file has been looked into, which changes its row.
    await expect(page.getByText('Not checked yet')).toHaveCount(0)
    expect(Math.abs((await clear.boundingBox())!.y - before)).toBeLessThanOrEqual(1)
    await page.mouse.up()
    await expect(rows(page)).toHaveCount(0)
  })

test('files still being read when the list is cleared stay out of it', async ({ page }) => {
  await page.addInitScript(() => {
    const read = Blob.prototype.arrayBuffer
    const gate = { hold: false, open: () => {} }
    Object.assign(window, { gate })
    Blob.prototype.arrayBuffer = async function () {
      if (gate.hold) await new Promise<void>((resolve) => (gate.open = resolve))
      return read.call(this)
    }
  })
  type Gate = { gate: { hold: boolean; open: () => void } }
  await page.goto('/video')
  await choose(page, clip('first.mp4', 'clip.mp4'))
  await expect(rows(page)).toHaveCount(1)
  await page.evaluate(() => void ((window as unknown as Gate).gate.hold = true))
  await choose(page, clip('late.mp4', 'clip.mp4'))
  await button(page, 'Clear list').click()
  await expect(rows(page)).toHaveCount(0)
  await page.evaluate(() => {
    const { gate } = window as unknown as Gate
    gate.hold = false
    gate.open()
  })
  await page.waitForTimeout(500)
  await expect(rows(page)).toHaveCount(0)
  // And the next files are taken as usual.
  await choose(page, clip('next.mp4', 'clip.mp4'))
  await expect(rows(page)).toHaveCount(1)
})

test('a closed preview lets go of its file without errors', async ({ page }) => {
  test.slow()
  await page.goto('/video')
  // By script: the toast can lie over these buttons.
  const press = (name: string) => button(page, name).evaluate((el: HTMLElement) => el.click())
  for (let round = 0; round < 15; round++) {
    await choose(page, clip('a.mp4', 'clip.mp4'))
    await press('Convert 1 file')
    await expect(button(page, 'Save a.mp4')).toBeVisible(SLOW)
    await press('Preview a.mp4')
    // Some rounds close at once, while the video is still being read.
    if (round % 2) await page.waitForTimeout(150)
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await press('Clear list')
  }
  await page.waitForTimeout(3500)
  // WebKit's own video controls log this when a dialog shuts before their icons have loaded,
  // whether or not the file has been released.
  problems = problems.filter((m) => !m.startsWith('Button failed to load, iconName = '))
})

test('focus stays close by when the pressed button goes away', async ({ page }) => {
  await page.goto('/video')
  await choose(page, clip('a.mts'))
  const customise = button(page, 'Customise this file: a.mts')
  await customise.click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('summary').click()
  await dialog.getByRole('slider', { name: 'Quality' }).press('ArrowRight')
  await dialog.getByRole('button', { name: "Use the preset's quality" }).press('Enter')
  await expect(dialog.getByRole('slider', { name: 'Quality' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Use these settings' }).click()
  await button(page, 'Use batch settings: a.mts').press('Enter')
  await expect(customise).toBeFocused()
})

test('720p and Deinterlace re-encode', { tag: SAFARI_CRASH }, async ({ page }) => {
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

test(
  'a cancelled clip is followed by one that converts',
  { tag: SAFARI_CRASH },
  async ({ page }) => {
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
  },
)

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
  await fakeHugeFiles(page)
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

test('720p sets the short side of a clip held upright', { tag: SAFARI_CRASH }, async ({ page }) => {
  test.slow()
  await page.goto('/video')
  await choose(page, clip('a.mp4', 'upright.mp4'))
  await inSettings(page, () => page.getByRole('radio', { name: '720p' }).check())
  await button(page, 'Convert 1 file').click()
  await expect(button(page, 'Save a.mp4')).toBeVisible(SLOW)
  const path = await save(page, 'a.mp4')
  expect(probe(path).video).toMatchObject({ width: 720, height: 1280 })
  // The turn has been made, so it must not be asked for again.
  expect(desktop('ffprobe', ['-v', 'error', '-show_streams', path])).not.toContain('rotation=')
})

test(
  'a large file sent from Home during a run is asked about first',
  { tag: SAFARI_CRASH },
  async ({ page }) => {
    test.slow()
    await fakeHugeFiles(page)
    await page.goto('/video')
    await choose(page, clip('a.mts'), clip('b.mts'), clip('c.mts'))
    await inSettings(page, () => page.getByRole('radio', { name: 'Smaller file' }).check())
    await button(page, 'Convert 3 files').click()
    await expect(row(page, 'a.mts')).toContainText('Converting', SLOW)

    const fromHome = async (...files: Upload[]) => {
      await page.getByRole('banner').getByRole('link', { name: 'Swapfile' }).click()
      await expect(page.getByRole('heading', { name: 'Pick a category' })).toBeVisible()
      await choose(page, ...files)
    }
    const warning = page.getByRole('dialog')
    await fromHome(clip('huge.mts'))
    await expect(warning).toContainText('too large')
    await warning.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('status')).toHaveText('1 file not added.')
    await expect(rows(page)).toHaveCount(3)

    await fromHome(clip('d.mts'), { ...corrupt, name: 'notes.txt', buffer: Buffer.from('hello') })
    await expect(rows(page)).toHaveCount(4)
    await expect(warning).toHaveCount(0)
    await expect(page.getByRole('status')).toHaveText(/notes\.txt isn't a type.* 1 file added\./)
  },
)

/** Reloads in the middle of a conversion, as a page that crashed would come back. */
async function reloadMidway(page: Page) {
  page.on('dialog', (dialog) => void dialog.accept())
  await page.reload()
}

test(
  'a reload during a conversion offers the files again, with their settings',
  { tag: SAFARI_CRASH },
  async ({ page }) => {
    test.slow()
    await page.goto('/video')
    await choose(page, clip('done.mts'), clip('a.mts'), clip('b.mts'))
    await button(page, 'Customise this file: b.mts').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('radio', { name: 'MOV' }).check()
    await dialog.getByRole('button', { name: 'Use these settings' }).click()
    await inSettings(page, () => page.getByRole('radio', { name: 'Smaller file' }).check())
    await button(page, 'Convert 3 files').click()
    await expect(row(page, 'done.mts')).toContainText('Done', SLOW)
    await expect(row(page, 'a.mts')).toContainText('Converting')
    await reloadMidway(page)

    await expect(dialog).toContainText("The page reloaded during a conversion. These files weren't")
    await expect(dialog.getByRole('listitem')).toHaveText(['a.mts', 'b.mts'])
    await expect(dialog).toContainText('1 file had finished.')
    const picking = page.waitForEvent('filechooser')
    await dialog.getByRole('button', { name: 'Re-add files' }).click()
    await (await picking).setFiles([clip('a.mts'), clip('b.mts')])
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('2 files added with the same settings.')).toBeVisible()
    await expect(rows(page)).toHaveCount(2)
    await expect(row(page, 'b.mts')).toContainText('Custom settings')
    await expect(row(page, 'a.mts')).not.toContainText('Custom settings')
    await expect(row(page, 'a.mts')).toContainText('Re-encode', SLOW)
    await inSettings(page, () =>
      expect(page.getByRole('radio', { name: 'Smaller file' })).toBeChecked(),
    )

    // Asked once: nothing is running now, so the next load is an ordinary one.
    await page.reload()
    await expect(page.getByText('No files yet.')).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(dialog).toHaveCount(0)
  },
)

test(
  'nothing is offered after a cancel, or while another tab is converting',
  { tag: SAFARI_CRASH },
  async ({ page, context }) => {
    test.slow()
    await page.goto('/video')
    // Three, so that the run outlasts the look from the other tab.
    await choose(page, clip('a.mts'), clip('b.mts'), clip('c.mts'))
    await inSettings(page, () => page.getByRole('radio', { name: 'Smaller file' }).check())
    await button(page, 'Convert 3 files').click()
    await expect(row(page, 'a.mts')).toContainText('Converting', SLOW)
    const other = await context.newPage()
    await other.goto('/')
    await other.waitForTimeout(1500)
    await expect(other.getByRole('dialog')).toHaveCount(0)
    await other.close()

    // By script: finishing files keep the button moving.
    await button(page, 'Cancel').evaluate((el: HTMLElement) => el.click())
    await expect(button(page, 'Cancel')).toHaveCount(0)
    await page.reload()
    await page.waitForTimeout(1500)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  },
)

test(
  'safer mode is offered in Safari only, and slows re-encodes only',
  { tag: SAFARI_CRASH },
  async ({ page }, info) => {
    test.slow()
    const safer = page.getByRole('checkbox', { name: 'Use safer mode for re-encodes' })
    await page.goto('/about')
    await expect(page.getByRole('heading', { name: 'How it works' })).toBeVisible()
    await expect(safer).toHaveCount(info.project.name === 'iphone' ? 1 : 0)

    await page.goto('/video')
    await choose(page, clip('a.mts'))
    await inSettings(page, () => page.getByRole('radio', { name: 'Smaller file' }).check())
    await button(page, 'Convert 1 file').click()
    await expect(row(page, 'a.mts')).toContainText('Converting', SLOW)
    await reloadMidway(page)
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(safer).toHaveCount(info.project.name === 'iphone' ? 1 : 0)
    if (info.project.name !== 'iphone') return
    await safer.check()
    await dialog.getByRole('button', { name: 'Close' }).click()

    // Fast copies keep their threads.
    const tray = page.getByTestId('taskbar')
    await choose(page, clip('a.mts', 'progressive.mts'))
    await button(page, 'Convert 1 file').click()
    await expect(button(page, 'Save a.mp4')).toBeVisible(SLOW)
    await expect(tray).toContainText('Fast mode')
    await inSettings(page, () => page.getByRole('radio', { name: '480p' }).check())
    await inSettings(page, () => page.getByRole('radio', { name: 'Smaller file' }).check())
    await button(page, 'Convert again').click()
    await expect(button(page, 'Save a.mp4')).toBeVisible(SLOW)
    await expect(tray).toContainText('Slow mode')

    await page.goto('/about')
    await expect(safer).toBeChecked()
    await safer.uncheck()
    await page.reload()
    await expect(safer).not.toBeChecked()
  },
)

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
