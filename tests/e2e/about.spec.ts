import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { CORE_URLS, ENGINE_CACHE } from '../../src/pwa/caches'

const HINT = 'Tap Share, then Add to Home Screen'
const ENGINES = [
  'Video and audio, Fast mode',
  'Video and audio, Slow mode',
  'Opening HEIC photos',
  'Saving AVIF pictures',
  'Showing and converting PDF pages',
]

let problems: string[]
test.beforeEach(({ page }) => {
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => void (m.type() === 'error' && problems.push(m.text())))
})
test.afterEach(() => expect(problems).toEqual([]))

/** The engine list as "name: state" lines. */
const list = (page: Page) =>
  page
    .getByRole('heading', { name: 'Engines on this device' })
    .locator('xpath=following-sibling::ul[1]')
    .getByRole('listitem')
const expected = (...cached: number[]) =>
  ENGINES.map((name, i) => name + (cached.includes(i) ? 'On this device' : 'Not downloaded yet'))

const cached = (page: Page) =>
  page.evaluate(async (name) => (await caches.has(name)) as boolean, ENGINE_CACHE)

test('the engine list follows the cache, and clearing asks first', async ({ page }) => {
  await page.goto('/about')
  await expect(list(page)).toHaveText(expected())

  // One whole engine, one file of another, and one of ours that is found by its name.
  const urls = [...CORE_URLS['ffmpeg-mt'], CORE_URLS['ffmpeg-st'][0]!, '/assets/heic-to-abc.js']
  await page.evaluate(
    async ([name, urls]) => {
      const cache = await caches.open(name)
      for (const url of urls) await cache.put(url, new Response('x'))
    },
    [ENGINE_CACHE, urls] as const,
  )
  // Away and back inside the app: Playwright's WebKit drops what is cached on a reload.
  await page.getByRole('link', { name: 'Swapfile', exact: true }).click()
  await page.getByRole('link', { name: 'About' }).click()
  await expect(list(page)).toHaveText(expected(0, 2))

  const clear = page.getByRole('button', { name: 'Clear cached engines' })
  const dialog = page.getByRole('dialog', { name: 'Clear cached engines?' })
  await clear.click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(clear).toBeFocused()
  await expect(list(page)).toHaveText(expected(0, 2))
  expect(await cached(page)).toBe(true)

  await clear.click()
  await page.keyboard.press('Escape')
  await expect(clear).toBeFocused()

  await clear.click()
  await dialog.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(list(page)).toHaveText(expected())
  await expect(clear).toBeFocused()
  expect(await cached(page)).toBe(false)
})

test('About says which mode video runs in, and why when slow', async ({ page }, info) => {
  await page.goto('/about')
  await expect(
    page.getByText(
      info.project.name === 'no-isolation'
        ? "Slow mode: video converts on one processor core, because this browser hasn't allowed it"
        : 'Fast mode: video converts on several processor cores.',
    ),
  ).toBeVisible()
})

test('About says that safer mode slows re-encodes', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone', 'Only Safari has safer mode.')
  await page.goto('/about')
  const slower = page.getByText('Fast mode, but re-encodes run in Slow mode')
  await expect(slower).toHaveCount(0)
  await page.getByRole('checkbox', { name: /^Use safer mode/ }).check()
  await expect(slower).toBeVisible()
  await page.reload()
  await expect(slower).toBeVisible()
})

/** What Chrome sends when the app can be installed. */
const offer = (page: Page) =>
  page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true })
    const counter = window as unknown as { prompts: number }
    counter.prompts = 0
    Object.assign(event, { prompt: () => Promise.resolve(void counter.prompts++) })
    window.dispatchEvent(event)
  })

test('"Install app" is there while the browser offers it', async ({ page }) => {
  await page.goto('/about')
  const button = page.getByRole('button', { name: 'Install app' })
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(button).toHaveCount(0)
  await offer(page)
  await button.click()
  await expect(button).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { prompts: number }).prompts)).toBe(1)
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(page.getByText('Swapfile is installed on this device.')).toBeVisible()
})

/** A conversion that finishes, without any engine. */
async function convert(page: Page) {
  await page.goto('/pictures')
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'logo.svg',
      mimeType: '',
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>',
      ),
    })
  await page.getByRole('button', { name: 'Convert 1 file' }).click()
  await expect(page.getByRole('button', { name: /^Save / })).toBeVisible()
}

test('the iPhone hint shows once and dismisses for good', async ({ page, context }, info) => {
  const iphone = info.project.name === 'iphone'
  await convert(page)
  await expect(page.getByText(HINT, { exact: true })).toHaveCount(iphone ? 1 : 0)
  if (iphone) {
    // It takes no focus, and stays on screen without reaching the taskbar, however far down.
    const dismiss = page.getByRole('button', { name: 'Dismiss: Add to Home Screen' })
    await expect(dismiss).not.toBeFocused()
    await page.setViewportSize({ width: 320, height: 640 })
    for (const top of [0, 200, 9999]) {
      await page.evaluate((top) => scrollTo(0, top), top)
      await expect(dismiss).toBeInViewport({ ratio: 1 })
      const hint = await dismiss.boundingBox()
      const bar = await page.locator('.taskbar').boundingBox()
      expect(hint!.y + hint!.height).toBeLessThanOrEqual(bar!.y)
    }
    await dismiss.click()
    await expect(page.getByText(HINT, { exact: true })).toHaveCount(0)
  }
  // A second visit, and another finished conversion.
  const again = await context.newPage()
  await convert(again)
  await expect(again.getByText(HINT, { exact: true })).toHaveCount(0)
})

test('the iPhone hint comes on the second visit, and About always says it', async ({
  page,
  context,
}, info) => {
  const iphone = info.project.name === 'iphone'
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText(HINT, { exact: true })).toHaveCount(0)
  const again = await context.newPage()
  await again.goto('/about')
  await expect(again.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(again.getByText(HINT, { exact: true })).toHaveCount(iphone ? 1 : 0)
  await expect(again.getByText(`${HINT}. Share is the square`)).toHaveCount(iphone ? 1 : 0)
})

test('the installed app gets no hint', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await page.goto('/about')
  await expect(page.getByText("You're using the installed app.")).toBeVisible()
  await convert(page)
  await expect(page.getByText(HINT)).toHaveCount(0)
})

test('every icon in the manifest has its size, and the maskable mark is safe', async ({ page }) => {
  await page.goto('/about')
  expect(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')).toBe(
    '/icons/apple-touch-icon.png',
  )
  const manifest = (await (await page.request.get('/manifest.webmanifest')).json()) as {
    icons: { src: string; sizes: string; purpose: string }[]
  }
  expect(manifest.icons).toHaveLength(4)
  const icons = [
    ...manifest.icons,
    { src: '/icons/apple-touch-icon.png', sizes: '180x180', purpose: 'apple' },
  ]
  for (const { src, sizes, purpose } of icons) {
    const found = await page.evaluate(async (src) => {
      const response = await fetch(src)
      const bitmap = await createImageBitmap(await response.blob())
      const { width, height } = bitmap
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')!
      context.drawImage(bitmap, 0, 0)
      const { data } = context.getImageData(0, 0, width, height)
      /** How far from the middle, as a share of the width, anything but the background reaches. */
      let reach = 0
      for (let at = 0; at < data.length; at += 4) {
        const same = [0, 1, 2, 3].every((c) => Math.abs(data[at + c]! - data[c]!) < 8)
        if (same) continue
        const x = ((at / 4) % width) + 0.5 - width / 2
        const y = Math.floor(at / 4 / width) + 0.5 - height / 2
        reach = Math.max(reach, Math.hypot(x, y) / width)
      }
      return { size: `${width}x${height}`, corner: data[3], reach }
    }, src)
    expect(found.size, src).toBe(sizes)
    if (purpose === 'any') continue
    // Opaque to the edges, with the mark inside the middle 80%.
    expect(found.corner, src).toBe(255)
    expect(found.reach, src).toBeGreaterThan(0.2)
    expect(found.reach, src).toBeLessThanOrEqual(0.4)
  }
})

test('About is accessible and fits, with 48px targets', async ({ page }) => {
  await page.goto('/about')
  await expect(list(page)).toHaveText(expected())
  await offer(page)
  for (const width of [320, 360, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.map((v) => `${width} ${v.id}: ${v.nodes[0]?.html}`)).toEqual([])
    await expect
      .poll(
        () =>
          page.evaluate(() => ({
            overflow: document.documentElement.scrollWidth - innerWidth,
            small: [...document.querySelectorAll('button, a, label')]
              .map((el) => ({ box: el.getBoundingClientRect(), text: el.textContent }))
              // The skip link is clipped away until it has the focus.
              .filter(({ text }) => text !== 'Skip to content')
              .filter(({ box }) => box.width > 0 && (box.height < 47.5 || box.width < 47.5))
              .map(({ text }) => text),
          })),
        { message: `at ${width}px` },
      )
      .toEqual({ overflow: 0, small: [] })
  }
  await page.getByRole('button', { name: 'Clear cached engines' }).click()
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations).toEqual([])
})
