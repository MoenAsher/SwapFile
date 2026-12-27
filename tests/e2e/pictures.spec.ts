import { readFileSync } from 'node:fs'
import type { Download } from '@playwright/test'
import { serveCore } from '../support/ffmpeg-core'
import { expect, test, type Page } from '../support/test'

const fixture = (name: string) => readFileSync(`tests/fixtures/${name}`)
const picture = (name: string, source = 'photo.heic') => ({
  name,
  mimeType: '',
  buffer: fixture(source),
})
const corrupt = {
  name: 'broken.jpg',
  mimeType: '',
  buffer: Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02]),
}
type Upload = ReturnType<typeof picture>

const choose = (page: Page, ...files: Upload[]) =>
  page.locator('input[type=file]').first().setInputFiles(files)
const rows = (page: Page) => page.getByRole('list', { name: 'Files to convert' }).locator('li')
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })

async function bytes(download: Download): Promise<Buffer> {
  return readFileSync(await download.path())
}

async function downloadFrom(page: Page, name: string) {
  const event = page.waitForEvent('download')
  await button(page, name).click()
  return event
}

/** The names and contents of a zip whose entries are stored uncompressed. */
function unzip(zip: Buffer): { name: string; data: Buffer }[] {
  const entries = []
  const end = zip.lastIndexOf('PK\x05\x06', zip.length - 1, 'latin1')
  let at = zip.readUInt32LE(end + 16)
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const size = zip.readUInt32LE(at + 20)
    const nameLength = zip.readUInt16LE(at + 28)
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength)
    const local = zip.readUInt32LE(at + 42)
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    entries.push({ name, data: zip.subarray(start, start + size) })
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  return entries
}

/** Decodes a picture in the page: its size and the colour near each corner. */
async function decode(page: Page, data: Buffer) {
  return page.evaluate(async (base64) => {
    const raw = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([raw], { type: 'image/jpeg' }))
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const [right, bottom] = [bitmap.width - 3, bitmap.height - 3]
    const corners = [
      [2, 2],
      [right, 2],
      [2, bottom],
      [right, bottom],
    ].map(([x, y]) => {
      const pixel = context.getImageData(x!, y!, 1, 1).data
      // Rounded to on or off, since JPEG shifts pure colours slightly.
      return [...pixel.slice(0, 3)].map((v) => (v > 128 ? 1 : 0)).join('')
    })
    return { width: bitmap.width, height: bitmap.height, corners }
  }, data.toString('base64'))
}

const UPRIGHT = { width: 60, height: 80, corners: ['100', '010', '001', '111'] }

let problems: string[]
test.beforeEach(({ page }) => {
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
})
test.afterEach(() => expect(problems).toEqual([]))

test('three HEIC photos become three upright JPGs in one zip, without location', async ({
  page,
}) => {
  await page.goto('/pictures')
  await choose(page, picture('photo.heic'), picture('photo.heic'), picture('photo.heic'))
  await button(page, 'Convert 3 files').click()
  await expect(page.getByText('3 files ready.')).toBeVisible()
  // Files finish in any order, so the numbering doesn't follow the rows.
  for (const name of ['photo.jpg', 'photo (2).jpg', 'photo (3).jpg'])
    await expect(button(page, `Save ${name}`)).toBeVisible()
  // Browsers that can't show HEIC take the finished JPG as the row's picture.
  const thumbs = rows(page).locator('img')
  await expect(thumbs).toHaveCount(3)
  await expect
    .poll(() => thumbs.first().evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBe(60)

  const download = await downloadFrom(page, 'Download all (.zip)')
  expect(download.suggestedFilename()).toBe('swapfile-pictures.zip')
  const entries = unzip(await bytes(download))
  expect(entries.map((e) => e.name).sort()).toEqual(['photo (2).jpg', 'photo (3).jpg', 'photo.jpg'])
  for (const { data } of entries) {
    expect(await decode(page, data)).toEqual(UPRIGHT)
    // Stripping is the default: no Exif segment at all, so no GPS.
    expect(data.includes('Exif\0\0', 0, 'latin1')).toBe(false)
  }
})

test('keeping camera info still removes location and keeps the photo upright', async ({
  page,
}, info) => {
  await page.goto('/pictures')
  await choose(page, picture('photo.jpg', 'photo.jpg'))
  if (info.project.name !== 'desktop') await button(page, 'Settings').click()
  await page.getByRole('checkbox', { name: 'Keep date & camera info' }).check()
  if (info.project.name !== 'desktop') await button(page, 'Done').click()
  await button(page, 'Convert 1 file').click()

  const data = await bytes(await downloadFrom(page, 'Save photo.jpg'))
  expect(data.includes('TestCam', 0, 'latin1')).toBe(true)
  // The GPS directory is found through tag 0x8825, in either byte order.
  expect(data.includes('\x88\x25\x00\x04', 0, 'latin1')).toBe(false)
  expect(data.includes('\x25\x88\x04\x00', 0, 'latin1')).toBe(false)
  expect(await decode(page, data)).toEqual(UPRIGHT)
})

test('Save, Preview and Convert again work on a finished file', async ({ page }) => {
  await page.goto('/pictures')
  await choose(page, picture('holiday.heic'))
  await button(page, 'Convert 1 file').click()

  const download = await downloadFrom(page, 'Save holiday.jpg')
  expect(download.suggestedFilename()).toBe('holiday.jpg')
  await expect(button(page, 'Download all (.zip)')).toHaveCount(0)

  await button(page, 'Preview holiday.jpg').click()
  const dialog = page.getByRole('dialog')
  const shown = dialog.getByRole('img', { name: 'Preview of holiday.jpg' })
  await expect.poll(() => shown.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(60)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()

  await button(page, 'Convert again').click()
  await expect(button(page, 'Save holiday.jpg')).toBeVisible()
})

test('a finished file is still there after going Home and back', async ({ page }) => {
  await page.goto('/pictures')
  await choose(page, picture('a.heic'))
  await button(page, 'Convert 1 file').click()
  await expect(button(page, 'Save a.jpg')).toBeVisible()
  await button(page, 'Close').click()
  await page
    .getByRole('main')
    .getByRole('link', { name: /^Pictures/ })
    .click()
  await expect(button(page, 'Save a.jpg')).toBeVisible()
})

test('a corrupt file fails with Details while the others finish', async ({ page }) => {
  await page.goto('/pictures')
  await choose(page, picture('a.heic'), corrupt, picture('b.jpg', 'photo.jpg'))
  await button(page, 'Convert 3 files').click()
  await expect(button(page, 'Save b.jpg')).toBeVisible()
  await expect(button(page, 'Save a.jpg')).toBeVisible()
  const failed = rows(page).filter({ hasText: 'broken.jpg' })
  await expect(failed).toContainText("This file couldn't be read.")
  await failed.getByRole('button', { name: 'Details' }).click()
  await expect(failed.locator('pre')).not.toBeEmpty()
  await expect(page.getByText("1 file couldn't be converted. 2 files ready.")).toBeVisible()

  // The balloon must not cover the taskbar, at the top of the page or the end of it.
  const gap = async () => {
    const balloon = await page
      .getByText("1 file couldn't be converted.")
      .locator('..')
      .boundingBox()
    const bar = await page.getByTestId('taskbar').boundingBox()
    return bar!.y - (balloon!.y + balloon!.height)
  }
  await expect.poll(gap).toBeGreaterThanOrEqual(0)
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect.poll(gap).toBeGreaterThanOrEqual(0)
})

test('cancelling mid-batch keeps finished files and frees the rest at once', async ({
  page,
  context,
}) => {
  // A decoder that never arrives leaves the HEIC files converting for good.
  await context.route(/\/assets\/heic[^/]*\.js$/, () => {})
  await page.goto('/pictures')
  await choose(page, picture('a.jpg', 'photo.jpg'), picture('slow.heic'), picture('slow2.heic'))
  await button(page, 'Convert 3 files').click()
  await expect(button(page, 'Save a.jpg')).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Overall progress' })).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Converting slow.heic' })).toBeVisible()

  await button(page, 'Cancel slow2.heic').click()
  await expect(rows(page).filter({ hasText: 'slow2.heic' })).toContainText('Waiting')
  await button(page, 'Cancel').click()
  await expect(rows(page).filter({ hasText: 'slow.heic' })).toContainText('Waiting')
  await expect(button(page, 'Convert 2 files')).toBeVisible()
  await expect(button(page, 'Save a.jpg')).toBeVisible()
  await expect(page.getByText('Conversion complete')).toHaveCount(0)
})

test('Video takes a camera clip from an unfiltered picker and refuses what is not a video', async ({
  page,
  context,
}, { project }) => {
  await serveCore(context)
  await page.goto('/video')
  // An iPhone's main button has no filter, so it needs no second one.
  const picker = project.name === 'iphone' ? /^(Choose|Add more) files$/ : 'Show all files'
  await expect(button(page, 'Show all files')).toHaveCount(project.name === 'iphone' ? 0 : 1)
  const pick = async (file: { name: string; mimeType: string; buffer: Buffer }) => {
    const chooser = page.waitForEvent('filechooser')
    await button(page, picker).click()
    const opened = await chooser
    expect(await opened.element().getAttribute('accept')).toBeNull()
    await opened.setFiles(file)
  }
  await pick(picture('clip.MTS', 'sample.mts'))
  await expect(rows(page)).toContainText(['clip.MTS'])
  await pick({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(page.getByRole('status')).toHaveText(
    "This isn't a video file. Try the Pictures or Audio tool.",
  )
  await pick(picture('photo.jpg', 'photo.jpg'))
  await expect(page.getByRole('status')).toHaveText(
    "This isn't a video file. Try the Pictures or Audio tool.",
  )
  await expect(rows(page)).toHaveCount(1)
})

test('Home asks for nothing from the image engine', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (r) => requested.push(new URL(r.url()).pathname))
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const engine = /client|image\.worker|heic|webp|avif|piexif|\.wasm|PicturesPage/i
  expect(requested.filter((path) => engine.test(path))).toEqual([])
  // The pattern does match what Pictures loads.
  await page
    .getByRole('main')
    .getByRole('link', { name: /^Pictures/ })
    .click()
  await expect.poll(() => requested.filter((path) => /client/.test(path)).length).toBeGreaterThan(0)
})

test('the keyboard keeps its place through converting and previewing', async ({ page }) => {
  await page.goto('/pictures')
  await choose(page, picture('a.heic'), picture('b.heic'))
  await button(page, 'Convert 2 files').focus()
  // Focus must land on whatever replaces the pressed button, both when the run starts and ends.
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    document.addEventListener('focusin', (e) => seen.push((e.target as Element).textContent ?? ''))
  })
  await page.keyboard.press('Enter')
  await expect(button(page, 'Convert again')).toBeFocused()
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([
    'Cancel',
    'Convert again',
  ])

  const preview = page.getByRole('button', { name: /^Preview/ }).first()
  await preview.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).press('Enter')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(preview).toBeFocused()
})

test('the quality slider has a name', async ({ page }) => {
  await page.goto('/pictures')
  await choose(page, picture('a.heic'))
  // The taskbar, and with it the button, only appears once the file is listed.
  await expect(rows(page)).toHaveCount(1)
  const settings = button(page, 'Settings')
  if (await settings.isVisible()) await settings.click()
  await expect(page.getByRole('slider', { name: 'Quality', exact: true })).toHaveValue('85')
})

test('a batch finishes after leaving the page, then its workers stop', async ({ page }) => {
  await page.goto('/pictures')
  await choose(page, picture('a.heic'), picture('b.heic'))
  await button(page, 'Convert 2 files').click()
  await page.getByRole('link', { name: 'Swapfile' }).click()
  await expect(page.getByText('Conversion complete')).toBeVisible()
  await expect.poll(() => page.workers().length).toBe(0)
})
