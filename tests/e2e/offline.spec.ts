import { readFileSync } from 'node:fs'
import { ffmpegCore } from '../../src/config'
import { ENGINE_CACHE } from '../../src/pwa/caches'
import { goOffline, install, test } from '../support/host'
import { expect, type Page } from '../support/test'

test.use({ serviceWorkers: 'allow' })
test.beforeEach(({}, info) => {
  test.skip(info.project.name === 'no-isolation', 'The tests bring their own host and headers.')
})

const file = (name: string, mimeType = '') => ({
  name,
  mimeType,
  buffer: readFileSync(`tests/fixtures/${name}`),
})
const choose = (page: Page, ...files: ReturnType<typeof file>[]) =>
  page.locator('input[type=file]').first().setInputFiles(files)
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })
const SLOW = { timeout: 90_000 }

async function convertPicture(page: Page, name: string) {
  await choose(page, file(name))
  await button(page, 'Convert 1 file').click()
  await expect(button(page, /^Save .*\.jpg$/)).toBeVisible(SLOW)
}

async function convertClip(page: Page) {
  await choose(page, file('sample.mts'))
  await button(page, 'Convert 1 file').click()
  await expect(button(page, 'Save sample.mp4')).toBeVisible(SLOW)
}

async function merge(page: Page) {
  await choose(page, file('alpha.pdf'), file('beta.pdf'))
  const thumbnails = page.getByRole('list', { name: 'Files to convert' }).locator('canvas:visible')
  await expect(thumbnails).toHaveCount(2, SLOW)
  await button(page, 'Merge 2 PDFs').click()
  await expect(button(page, /^Save .*\.pdf$/)).toBeVisible(SLOW)
}

/** The engine cache's addresses, with the size of each file. */
const engineFiles = (page: Page) =>
  page.evaluate(async (name) => {
    const cache = await caches.open(name)
    const entries = await Promise.all(
      (await cache.keys()).map(async (request) => {
        const stored = await cache.match(request)
        return [request.url, (await stored!.blob()).size] as const
      }),
    )
    return Object.fromEntries(entries)
  }, ENGINE_CACHE)

test('every page opens and a picture converts without a network', async ({
  page,
  context,
  host,
}) => {
  const errors: string[] = []
  // Video and Sound fetch their engine as they open, which can't work before it was ever stored.
  const expected = host.core('')
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.startsWith(expected))
      errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await install(page, host)
  await goOffline(context, host)

  const tools = 'merge split organize from-images to-images compress number watermark'
  const routes = ['/', '/video', '/audio', '/pdf', '/about', '/video?from=a-link']
  for (const path of [...routes, ...tools.split(' ').map((t) => `/pdf/${t}`)]) {
    await page.goto(host.url + path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('heading', { name: /not found/i })).toHaveCount(0)
    expect(await page.evaluate(() => crossOriginIsolated), path).toBe(true)
  }
  await page.goto(`${host.url}/pictures`)
  await convertPicture(page, 'transparent.png')
  expect(errors).toEqual([])
})

test('what has converted once converts again without a network', async ({
  page,
  context,
  host,
}) => {
  test.setTimeout(240_000)
  await install(page, host, '/video')
  await convertClip(page)
  await page.goto(`${host.url}/pictures`)
  await convertPicture(page, 'photo.heic')
  await page.goto(`${host.url}/pdf/merge`)
  await merge(page)

  await goOffline(context, host)
  await page.goto(`${host.url}/video`)
  await page.reload()
  await convertClip(page)
  await page.goto(`${host.url}/pictures`)
  await convertPicture(page, 'photo.heic')
  await page.goto(`${host.url}/pdf/merge`)
  await merge(page)
})

test('a PDF that needs a font it never used before is drawn without a network', async ({
  page,
  context,
  host,
}) => {
  test.setTimeout(240_000)
  const convert = async (name: string) => {
    await choose(page, file(name))
    await button(page, 'Convert 1 file').click()
    await expect(button(page, /^Save /)).toBeVisible(SLOW)
  }
  await install(page, host, '/pdf/to-images')
  await convert('alpha.pdf')
  // About is what tells people that it's ready.
  const PDF = 'Showing and converting PDF pages'
  const kept = () =>
    expect(async () => {
      await page.getByRole('link', { name: 'Swapfile', exact: true }).click()
      await page.getByRole('link', { name: 'About', exact: true }).click()
      await expect(page.getByText(`${PDF}On this device`)).toBeVisible({ timeout: 1000 })
    }).toPass(SLOW)
  await kept()

  // Cleared, and used again without a reload.
  await button(page, 'Clear cached engines').click()
  await button(page, 'Clear').click()
  await expect(page.getByText(`${PDF}Not downloaded yet`)).toBeVisible()
  await page.getByRole('link', { name: 'Swapfile', exact: true }).click()
  await page.getByRole('main').getByRole('link', { name: 'PDFs' }).click()
  await page.getByRole('link', { name: 'PDF to images' }).click()
  await button(page, 'Convert again').click()
  await expect(button(page, /^Save /)).toBeVisible(SLOW)
  await kept()

  await goOffline(context, host)
  await page.goto(`${host.url}/pdf/to-images`)
  await convert('chinese.pdf')
  const saving = page.waitForEvent('download')
  await button(page, /^Save /).click()
  const picture = readFileSync(await (await saving).path()).toString('base64')
  const dark = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
    const canvas = new OffscreenCanvas(image.width, image.height)
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
    return pixels.filter((value, i) => i % 4 === 0 && value < 100).length
  }, picture)
  expect(dark).toBeGreaterThan(100)
})

test('cleared and damaged engine files are downloaded again', async ({ page, host }) => {
  test.setTimeout(240_000)
  const downloads: string[] = []
  page.on('request', (r) => r.url().startsWith(host.core('')) && downloads.push(r.url()))
  await install(page, host, '/video')
  await convertClip(page)
  const core = ffmpegCore('mt')
  const wasm = host.core(core.wasm.file)
  expect((await engineFiles(page))[wasm]).toBe(core.wasm.bytes)

  await page.reload()
  downloads.length = 0
  await convertClip(page)
  expect(downloads).toEqual([])

  // What clearEngines() does to Cache Storage.
  await page.evaluate((name) => caches.delete(name), ENGINE_CACHE)
  await page.reload()
  await convertClip(page)
  expect(downloads).toContain(wasm)
  expect((await engineFiles(page))[wasm]).toBe(core.wasm.bytes)

  await page.evaluate(
    async ([name, url]) => (await caches.open(name)).put(url, new Response('damaged')),
    [ENGINE_CACHE, wasm] as const,
  )
  await page.reload()
  downloads.length = 0
  await convertClip(page)
  expect(downloads).toEqual([wasm])
  expect((await engineFiles(page))[wasm]).toBe(core.wasm.bytes)
})

test('a missing built file is not stored as the page', async ({ page, host }) => {
  await install(page, host)
  const missing = ['/assets/gone-1.js', '/assets/heic-to-gone.js']
  for (const path of missing)
    expect(
      await page.evaluate(
        (p) =>
          fetch(p).then(
            () => 'answered',
            () => 'failed',
          ),
        path,
      ),
    ).toBe('failed')
  const stored = await page.evaluate(async () => {
    const urls: string[] = []
    for (const name of await caches.keys())
      urls.push(...(await (await caches.open(name)).keys()).map((r) => r.url))
    return urls
  })
  expect(stored.filter((url) => url.includes('gone'))).toEqual([])
})

test('a new version waits to be asked, and only the tab that asks reloads', async ({
  page,
  context,
  host,
}) => {
  test.setTimeout(240_000)
  const released = (tab: Page) => tab.locator('meta[name=release]')
  const marked = (tab: Page) => tab.evaluate(() => 'untouched' in window)
  const mark = (tab: Page) => tab.evaluate(() => Object.assign(window, { untouched: true }))
  const balloon = (tab: Page) => tab.getByText('New version ready')

  await install(page, host, '/video')
  const other = await context.newPage()
  await install(other, host)
  await mark(page)
  await mark(other)

  host.release()
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update())
  await expect(balloon(page)).toBeVisible(SLOW)
  await expect(page.getByText('Restart to update.')).toBeVisible()
  await expect(balloon(other)).toBeVisible()

  await choose(page, file('sample.mts'))
  await button(page, 'Convert 1 file').click()
  await button(page, 'Restart').click()
  await expect(page.getByText('It can restart when the conversion has finished.')).toBeVisible()
  await expect(button(page, 'Save sample.mp4')).toBeVisible(SLOW)
  expect(await marked(page)).toBe(true)

  // The list would go, so it asks first.
  await button(page, 'Restart').click()
  const dialog = page.getByRole('dialog', { name: 'Restart to update?' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await marked(page)).toBe(true)
  await button(page, 'Restart').click()
  await dialog.getByRole('button', { name: 'Restart' }).click()
  await expect(released(page)).toHaveCount(1)
  await expect(balloon(page)).toHaveCount(0)

  // The other tab is as it was, and its files of the old version are still there.
  expect(await marked(other)).toBe(true)
  await expect(released(other)).toHaveCount(0)
  await other
    .getByRole('main')
    .getByRole('link', { name: /Pictures/ })
    .click()
  // Home stays up while the page's script loads, and it has a file input of its own.
  await expect(other.getByRole('heading', { level: 1, name: /picture/i })).toBeVisible()
  await convertPicture(other, 'transparent.png')
  expect(await marked(other)).toBe(true)
  // Its own button still works.
  await button(other, 'Restart').click()
  await other.getByRole('dialog').getByRole('button', { name: 'Restart' }).click()
  await expect(released(other)).toHaveCount(1)
})
