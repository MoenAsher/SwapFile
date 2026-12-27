import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '../support/test'
import { serveCore } from '../support/ffmpeg-core'

const clip = (name: string, source = name) => ({
  name,
  mimeType: '',
  buffer: readFileSync(`tests/fixtures/${source}`),
})
const corrupt = { name: 'broken.mp3', mimeType: '', buffer: Buffer.from('ID3 not really a song') }
type Upload = ReturnType<typeof clip>

const choose = (page: Page, ...files: Upload[]) =>
  page.locator('input[type=file]').first().setInputFiles(files)
const rows = (page: Page) => page.getByRole('list', { name: 'Files to convert' }).locator('li')
const row = (page: Page, name: string) => rows(page).filter({ hasText: name })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
/** Engine loading and converting take longer than the usual wait. */
const SLOW = { timeout: 90_000 }

/** Changes settings in the side panel, or in the sheet on a phone. */
async function inSettings(page: Page, change: () => Promise<unknown>) {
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

/** Runs desktop ffmpeg or ffprobe and returns what it printed. */
function desktop(tool: 'ffmpeg' | 'ffprobe', args: string[]): string {
  const run = spawnSync(tool, args, { encoding: 'utf8' })
  if (run.error) throw new Error(`These tests check outputs with desktop ${tool}: ${run.error}`)
  if (run.status !== 0) throw new Error(run.stderr)
  return run.stdout
}

interface Stream {
  codec_type: string
  codec_name: string
  disposition: { attached_pic: number }
  tags?: Record<string, string>
}

/** What desktop ffprobe sees in a file. Cover art is told apart from a picture track. */
function probe(path: string) {
  const out = desktop('ffprobe', [
    ...['-v', 'error', '-show_streams', '-show_format', '-of', 'json'],
    path,
  ])
  const { streams, format } = JSON.parse(out) as {
    streams: Stream[]
    format: { duration: string; tags?: Record<string, string> }
  }
  return {
    audio: streams.find((s) => s.codec_type === 'audio')!,
    video: streams.find((s) => s.codec_type === 'video' && !s.disposition.attached_pic),
    cover: streams.find((s) => s.disposition.attached_pic),
    duration: Number(format.duration),
    tags: format.tags ?? {},
  }
}

/** A fingerprint of the sound decoded to 16-bit samples. */
const soundHash = (path: string) =>
  desktop('ffmpeg', [
    ...['-v', 'error', '-i', path, '-map', '0:a', '-c:a', 'pcm_s16le', '-f', 'md5', '-'],
  ]).trim()

let problems: string[]
test.beforeEach(async ({ page, context }) => {
  await serveCore(context)
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    // WebKit's own audio controls log this on any page with a player, ours or not.
    if (m.type() === 'error' && !m.text().startsWith('Button failed to load, iconName = '))
      problems.push(m.text())
  })
})
test.afterEach(() => expect(problems).toEqual([]))

/** Converts what is chosen and saves one result. */
async function convert(page: Page, count: number, out: string) {
  await button(page, `Convert ${count} ${count === 1 ? 'file' : 'files'}`).click()
  await expect(button(page, `Save ${out}`)).toBeVisible(SLOW)
  return save(page, out)
}

test('a camera clip gives its sound as MP3 on the Audio page', async ({ page }) => {
  test.slow()
  await page.goto('/audio')
  await choose(page, clip('sample.mts'))
  await expect(row(page, 'sample.mts')).toContainText('0:03', SLOW)
  const result = probe(await convert(page, 1, 'sample.mp3'))
  expect(result.audio.codec_name).toBe('mp3')
  expect(result.video).toBeUndefined()
  expect(Math.abs(result.duration - 3)).toBeLessThan(0.1)
  await expect(button(page, 'Preview sample.mp3')).toHaveCount(0)
})

test('"Audio only" on the Video page does the same there', async ({ page }) => {
  test.slow()
  await page.goto('/video')
  await choose(page, clip('sample.mts'))
  await expect(row(page, 'sample.mts')).toContainText('Fast copy', SLOW)
  await inSettings(page, async () => {
    // By keyboard, so that the picker has to keep focus while the settings around it change.
    await radio(page, 'GIF').first().check()
    await radio(page, 'GIF').first().press('ArrowRight')
    await expect(radio(page, 'Audio only')).toBeFocused()
    await expect(radio(page, 'Audio only')).toBeChecked()
    await expect(radio(page, 'Fast, keep quality')).toHaveCount(0)
    await expect(radio(page, 'Standard')).toBeChecked()
  })
  await expect(row(page, 'sample.mts')).toContainText('0:03')
  await expect(row(page, 'sample.mts')).not.toContainText(/Fast copy|Re-encode/)
  await expect(page.getByText('Looks combed on motion?')).toHaveCount(0)
  const result = probe(await convert(page, 1, 'sample.mp3'))
  await expect(page).toHaveURL('/video')
  expect(result.audio.codec_name).toBe('mp3')
  expect(result.video).toBeUndefined()
  expect(Math.abs(result.duration - 3)).toBeLessThan(0.1)
  await expect(page.locator('audio[aria-label="sample.mp3"]')).toHaveCount(1)
  await expect(button(page, 'Preview sample.mp3')).toHaveCount(0)
})

test('M4A becomes MP3, MP3 becomes Opus and WAV becomes FLAC losslessly', async ({ page }) => {
  test.slow()
  await page.goto('/audio')
  await choose(page, clip('voice.m4a'))
  expect(probe(await convert(page, 1, 'voice.mp3')).audio.codec_name).toBe('mp3')

  await button(page, 'Clear list').click()
  await choose(page, clip('tagged.mp3'))
  await inSettings(page, () => radio(page, 'OGG').check())
  expect(probe(await convert(page, 1, 'tagged.ogg')).audio.codec_name).toBe('opus')

  await button(page, 'Clear list').click()
  await choose(page, clip('tone.wav'))
  await inSettings(page, async () => {
    await radio(page, 'FLAC').check()
    await expect(radio(page, 'Standard')).toHaveCount(0)
    await advanced(page)
    await expect(page.getByRole('combobox', { name: 'Bitrate' })).toHaveCount(0)
  })
  const flac = await convert(page, 1, 'tone.flac')
  expect(probe(flac).audio.codec_name).toBe('flac')
  expect(soundHash(flac)).toBe(soundHash('tests/fixtures/tone.wav'))
})

test('trimming 1 to 2 gives a second', async ({ page }) => {
  test.slow()
  await page.goto('/audio')
  await choose(page, clip('tagged.mp3'))
  await inSettings(page, async () => {
    await advanced(page)
    await page.getByRole('textbox', { name: 'Trim start' }).fill('1')
    await page.getByRole('textbox', { name: 'Trim end' }).fill('2')
  })
  const { duration } = probe(await convert(page, 1, 'tagged.mp3'))
  expect(Math.abs(duration - 1)).toBeLessThan(0.1)
})

test('MP3 to M4A keeps the title, artist and cover', async ({ page }) => {
  test.slow()
  await page.goto('/audio')
  await choose(page, clip('tagged.mp3'))
  await inSettings(page, () => radio(page, 'M4A').check())
  const result = probe(await convert(page, 1, 'tagged.m4a'))
  expect(result.tags).toMatchObject({ title: 'Test song', artist: 'Test artist' })
  expect(result.cover).toBeDefined()
})

/** Plays the row's player, or finds the message in its place. */
async function playsOrSays(page: Page, name: string): Promise<boolean> {
  const player = page.locator(`audio[aria-label="${name}"]`)
  const message = row(page, name).getByText('Preview not supported in this browser')
  await expect(player.or(message)).toBeVisible()
  const started = async () => {
    if (await message.isVisible()) return 'message'
    return player.evaluate(async (el: HTMLAudioElement) => {
      el.muted = true
      await el.play().catch(() => {})
      return el.currentTime > 0 ? 'plays' : 'not yet'
    })
  }
  await expect.poll(started).not.toBe('not yet')
  if ((await started()) === 'plays') return true
  // The message takes the player's place.
  await expect(player).toHaveCount(0)
  return false
}

test('a finished file plays in its row, or says that it cannot', async ({ page }, info) => {
  test.slow()
  await page.goto('/audio')
  await choose(page, clip('tagged.mp3'))
  const played: string[] = []
  for (const format of ['MP3', 'M4A', 'WAV', 'FLAC', 'OGG']) {
    await inSettings(page, () => radio(page, format).check())
    await page.locator('.start-button').click()
    const name = `tagged.${format.toLowerCase()}`
    await expect(button(page, `Save ${name}`)).toBeVisible(SLOW)
    played.push(`${format} ${(await playsOrSays(page, name)) ? 'plays' : 'no preview'}`)
  }
  // Playwright's WebKit has no FLAC. Everything else must really play.
  const flac = info.project.name === 'iphone' ? 'FLAC no preview' : 'FLAC plays'
  expect(played).toEqual(['MP3 plays', 'M4A plays', 'WAV plays', flac, 'OGG plays'])
  const report = `${info.project.name}: ${played.join(', ')}`
  console.log(report)
  await info.attach('playable-formats', { body: report, contentType: 'text/plain' })
  await button(page, 'Clear list').click()
  // Long enough for the player's file to be released.
  await page.waitForTimeout(3500)
})

test('a browser that cannot play a file is told so', async ({ page }) => {
  test.slow()
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.canPlayType = () => ''
  })
  await page.goto('/audio')
  await choose(page, clip('tone.wav'))
  await convert(page, 1, 'tone.mp3')
  await expect(row(page, 'tone.wav')).toContainText('Preview not supported in this browser')
  await expect(page.locator('audio')).toHaveCount(0)
})

test('one of two files can have settings of its own, and a bad one does not stop the other', async ({
  page,
}) => {
  test.slow()
  await page.goto('/audio')
  await choose(page, clip('tone.wav'), clip('voice.m4a'))
  await button(page, 'Customise this file: voice.m4a').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: 'WAV', exact: true }).check()
  await dialog.getByRole('button', { name: 'Use these settings' }).click()
  await expect(row(page, 'voice.m4a')).toContainText('Custom settings')
  await button(page, 'Convert 2 files').click()
  await expect(button(page, 'Save voice.wav')).toBeVisible(SLOW)
  await expect(button(page, 'Save tone.mp3')).toBeVisible()

  await button(page, 'Clear list').click()
  await choose(page, corrupt, clip('tone.wav'))
  await button(page, 'Convert 2 files').click()
  await expect(button(page, 'Save tone.mp3')).toBeVisible(SLOW)
  await expect(row(page, 'broken.mp3')).toContainText('Failed')
  // The message is the engine's to word; the console only says what it logged.
  problems = []
})

test('a video can go to sound on its own, among videos that stay videos', async ({ page }) => {
  test.slow()
  await page.goto('/video')
  await choose(page, clip('a.mts', 'sample.mts'), clip('b.mts', 'sample.mts'))
  await button(page, 'Customise this file: b.mts').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: 'Audio only' }).check()
  await dialog.getByRole('button', { name: 'Use these settings' }).click()
  await expect(row(page, 'b.mts')).toContainText('0:03', SLOW)
  await expect(row(page, 'a.mts')).toContainText('Fast copy')
  await button(page, 'Convert 2 files').click()
  await expect(button(page, 'Save b.mp3')).toBeVisible(SLOW)
  await expect(button(page, 'Save a.mp4')).toBeVisible()
})

/** Leaves the engine downloading for good, so that a run stays where it is. */
const holdEngine = (page: Page) =>
  page.context().route('https://cdn.jsdelivr.net/**', () => new Promise<void>(() => {}))

test('a reload during an audio run offers the files again, on the Audio page', async ({ page }) => {
  test.slow()
  await holdEngine(page)
  page.on('dialog', (dialog) => void dialog.accept())
  await page.goto('/audio')
  await choose(page, clip('tone.wav'), clip('voice.m4a'))
  await inSettings(page, () => radio(page, 'FLAC').check())
  await button(page, 'Convert 2 files').click()
  await expect(row(page, 'tone.wav')).toContainText('Converting')
  await page.context().unrouteAll({ behavior: 'ignoreErrors' })
  await serveCore(page.context())
  await page.goto('/')

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('listitem')).toHaveText(['tone.wav', 'voice.m4a'])
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  const picking = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'Re-add files' }).click()
  await (await picking).setFiles([clip('tone.wav'), clip('voice.m4a')])
  await expect(page).toHaveURL('/audio')
  await expect(rows(page)).toHaveCount(2)
  await inSettings(page, () => expect(radio(page, 'FLAC')).toBeChecked())
})

test('files sent from Home during an audio run join it', async ({ page }) => {
  test.slow()
  await holdEngine(page)
  await page.goto('/audio')
  await choose(page, clip('tone.wav'))
  await button(page, 'Convert 1 file').click()
  await page.getByRole('banner').getByRole('link', { name: 'Swapfile' }).click()
  await expect(page.getByRole('heading', { name: 'Pick a category' })).toBeVisible()
  await choose(page, clip('voice.m4a'))
  await expect(page).toHaveURL('/audio')
  await expect(rows(page)).toHaveCount(2)
  await expect(page.getByRole('status')).toHaveText('1 file added.')
  await choose(page, clip('photo.jpg'))
  await expect(page.getByRole('status')).toHaveText(
    "This isn't an audio or video file. Try the Pictures or PDF tool.",
  )
})

test('Home asks for nothing from the audio engine', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (r) => requested.push(r.url()))
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const engine = /cdn\.jsdelivr|ffmpeg|client|\.wasm|AudioPage/i
  expect(requested.filter((url) => engine.test(url))).toEqual([])
  // The pattern does match what Audio loads.
  await page
    .getByRole('main')
    .getByRole('link', { name: /^Audio/ })
    .click()
  await expect
    .poll(() => requested.filter((url) => /cdn\.jsdelivr/.test(url)).length, SLOW)
    .toBeGreaterThan(0)
})
