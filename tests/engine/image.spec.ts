import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import type { ImageSettings } from '../../src/engines/image/types'

const fixture = (name: string) => readFileSync(`tests/fixtures/${name}`).toString('base64')

interface Options {
  settings?: Partial<ImageSettings>
  /** Take OffscreenCanvas away first, to force the main thread. */
  fallback?: boolean
}

interface Output {
  type: string
  head: number[]
  width: number
  height: number
  /** RGBA near each corner: top left, top right, bottom left, bottom right. */
  corners: number[][]
  hasExif: boolean
  hasGps: boolean
}

type Outcome = Output | { error: string; message: string }

/** Converts in the page with the real engine, then decodes the result to look at it. */
async function convert(page: Page, name: string, data: string, options: Options = {}) {
  return page.evaluate(
    async ({ name, data, options }): Promise<Outcome> => {
      if (options.fallback) Reflect.deleteProperty(window, 'OffscreenCanvas')
      const path = '/src/engines/image/client.ts'
      const types = '/src/engines/image/types.ts'
      const { createImageEngine } = await import(/* @vite-ignore */ path)
      const { DEFAULT_IMAGE_SETTINGS } = await import(/* @vite-ignore */ types)
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const engine = createImageEngine()
      try {
        const result = await engine.convert(new File([bytes], name), {
          ...DEFAULT_IMAGE_SETTINGS,
          ...options.settings,
        })
        const out = new Uint8Array(await result.blob.arrayBuffer())
        const bitmap = await createImageBitmap(result.blob)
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
        ].map(([x, y]) => [...context.getImageData(x!, y!, 1, 1).data])
        const text = Array.from(out, (b) => String.fromCharCode(b)).join('')
        const at = text.indexOf('Exif\0\0')
        const piexifPath = '/node_modules/.vite/deps/piexifjs.js'
        let hasGps = false
        if (at >= 0 && result.blob.type === 'image/jpeg') {
          const { default: piexif } = await import(/* @vite-ignore */ piexifPath)
          hasGps = Object.keys(piexif.load(text).GPS).length > 0
        }
        return {
          type: result.blob.type,
          head: [...out.subarray(0, 16)],
          width: result.width,
          height: result.height,
          corners,
          hasExif: at >= 0,
          hasGps,
        }
      } catch (error) {
        const { name, message } = error as Error
        return { error: name, message }
      } finally {
        engine.dispose()
      }
    },
    { name, data, options },
  )
}

async function output(page: Page, name: string, options: Options = {}): Promise<Output> {
  const result = await convert(page, name, fixture(name), options)
  expect(result).not.toHaveProperty('error')
  return result as Output
}

/** Keeps one engine in the page, with a single slot so a stuck job would block the next. */
async function startEngine(page: Page, fallback: boolean) {
  await page.evaluate(
    async ({ data, fallback }) => {
      if (fallback) Reflect.deleteProperty(window, 'OffscreenCanvas')
      Object.defineProperty(navigator, 'hardwareConcurrency', { value: 1 })
      const path = '/src/engines/image/client.ts'
      const types = '/src/engines/image/types.ts'
      const { createImageEngine } = await import(/* @vite-ignore */ path)
      const { DEFAULT_IMAGE_SETTINGS } = await import(/* @vite-ignore */ types)
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const engine = createImageEngine()
      const run = (format: string, abortAfter?: number) => {
        const controller = new AbortController()
        if (abortAfter) setTimeout(() => controller.abort(), abortAfter)
        const file = new File([bytes], 'photo.jpg')
        const settings = { ...DEFAULT_IMAGE_SETTINGS, format }
        return engine.convert(file, settings, controller.signal).then(
          (r: { blob: Blob }) => r.blob.type,
          (e: Error) => (e.name === 'AbortError' ? e.name : e.message),
        )
      }
      Object.assign(window, { run })
    },
    { data: fixture('photo.jpg'), fallback },
  )
}

function job(page: Page, format: string, abortAfter?: number): Promise<string> {
  return page.evaluate(
    ({ format, abortAfter }) =>
      (window as unknown as { run(f: string, a?: number): Promise<string> }).run(
        format,
        abortAfter,
      ),
    { format, abortAfter },
  )
}

const RED = [255, 0, 0]
const GREEN = [0, 255, 0]
const BLUE = [0, 0, 255]
const WHITE = [255, 255, 255]

function expectColour(actual: number[] | undefined, expected: number[]) {
  expected.forEach((v, i) => expect(Math.abs((actual?.[i] ?? -999) - v)).toBeLessThan(50))
}

function expectUpright(result: Output) {
  ;[RED, GREEN, BLUE, WHITE].forEach((colour, i) => expectColour(result.corners[i], colour))
}

const ascii = (head: number[], from: number, to: number) =>
  String.fromCharCode(...head.slice(from, to))

const SIGNATURES = {
  jpg: (h: number[]) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff,
  png: (h: number[]) => h[0] === 0x89 && ascii(h, 1, 4) === 'PNG',
  webp: (h: number[]) => ascii(h, 0, 4) === 'RIFF' && ascii(h, 8, 12) === 'WEBP',
  avif: (h: number[]) => ascii(h, 4, 12) === 'ftypavif',
}
const FORMATS = ['jpg', 'png', 'webp', 'avif'] as const

test.beforeEach(async ({ page }) => {
  // Routing turns the HTTP cache off. Vite's dev server answers revalidations without the
  // COEP header, and WebKit then refuses to start the same worker a second time.
  await page.route('**/*', (route) => route.fallback())
  await page.goto('/')
})

for (const fallback of [false, true]) {
  test.describe(fallback ? 'on the main thread' : 'in a worker', () => {
    for (const name of ['photo.jpg', 'photo.heic']) {
      test(`${name} comes out upright and can be resized`, async ({ page }) => {
        const full = await output(page, name, { fallback })
        expect([full.width, full.height]).toEqual([60, 80])
        expectUpright(full)
        const small = await output(page, name, { fallback, settings: { maxEdge: 40 } })
        expect([small.width, small.height]).toEqual([30, 40])
        expectUpright(small)
      })
    }

    test('writes all four formats', async ({ page }) => {
      for (const format of FORMATS) {
        const result = await output(page, 'photo.heic', { fallback, settings: { format } })
        expect(SIGNATURES[format](result.head), format).toBe(true)
        expect(result.type).toBe(format === 'jpg' ? 'image/jpeg' : `image/${format}`)
        expectUpright(result)
      }
    })

    test('strips location whether metadata is kept or not', async ({ page }) => {
      for (const name of ['photo.jpg', 'photo.heic']) {
        for (const keepMetadata of [false, true]) {
          const result = await output(page, name, { fallback, settings: { keepMetadata } })
          expect(result.hasExif).toBe(keepMetadata)
          expect(result.hasGps).toBe(false)
          // A second turn from a leftover orientation tag would show here.
          expectUpright(result)
        }
      }
    })

    test('rejects a damaged file', async ({ page }) => {
      for (const head of ['\xff\xd8\xff\xe0', '\0\0\0\x18ftypheic\0\0\0\0mif1heic']) {
        const data = Buffer.from(`${head}not a picture`, 'latin1').toString('base64')
        const result = await convert(page, 'broken.jpg', data, { fallback })
        expect(result).toEqual({
          error: 'ConversionError',
          message: expect.stringContaining("couldn't be read"),
        })
      }
    })
  })
}

test('the next file still converts after a damaged one', async ({ page }) => {
  const results = await page.evaluate(async (data) => {
    const path = '/src/engines/image/client.ts'
    const types = '/src/engines/image/types.ts'
    const { createImageEngine } = await import(/* @vite-ignore */ path)
    const { DEFAULT_IMAGE_SETTINGS } = await import(/* @vite-ignore */ types)
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const engine = createImageEngine()
    const run = (file: File) =>
      engine.convert(file, DEFAULT_IMAGE_SETTINGS).then(
        () => 'done',
        (e: Error) => e.name,
      )
    const broken = new File([new Uint8Array([0xff, 0xd8, 0xff, 0])], 'broken.jpg')
    const all = [await run(broken), await run(new File([bytes], 'photo.jpg'))]
    engine.dispose()
    return all
  }, fixture('photo.jpg'))
  expect(results).toEqual(['ConversionError', 'done'])
})

test('transparency takes the background in JPG and survives elsewhere', async ({ page }) => {
  const jpg = await output(page, 'transparent.png', { settings: { background: '#0000ff' } })
  expectColour(jpg.corners[0], RED)
  expectColour(jpg.corners[1], BLUE)
  for (const format of ['png', 'webp', 'avif'] as const) {
    const result = await output(page, 'transparent.png', { settings: { format } })
    expect(result.corners[0]?.[3], format).toBeGreaterThan(240)
    expect(result.corners[1]?.[3], format).toBeLessThan(10)
  }
})

test('rasterises an SVG that only has a viewBox', async ({ page }) => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 80">' +
    '<path fill="#f00" d="M0 0h30v40H0z"/><path fill="#0f0" d="M30 0h30v40H30z"/>' +
    '<path fill="#00f" d="M0 40h30v40H0z"/><path fill="#fff" d="M30 40h30v40H30z"/></svg>'
  const data = Buffer.from(svg).toString('base64')
  const result = (await convert(page, 'a.svg', data, { settings: { format: 'png' } })) as Output
  expect([result.width, result.height]).toEqual([60, 80])
  expectUpright(result)
})

test('writes AVIF without cross-origin isolation', async ({ page }) => {
  await page.route(
    (url) => url.pathname === '/',
    async (route) => {
      const response = await route.fetch()
      const headers = response.headers()
      delete headers['cross-origin-opener-policy']
      delete headers['cross-origin-embedder-policy']
      await route.fulfill({ response, headers })
    },
  )
  await page.goto('/')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false)
  for (const fallback of [false, true]) {
    const result = await output(page, 'photo.jpg', { fallback, settings: { format: 'avif' } })
    expect(SIGNATURES.avif(result.head)).toBe(true)
  }
})

for (const [maxEdge, width, height] of [
  [1080, 1080, 810],
  [null, 4096, 3072],
] as const) {
  test(`draws a huge viewBox-only SVG at ${width}x${height}`, async ({ page }) => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40000 30000">' +
      '<path fill="#f00" d="M0 0h20000v15000H0z"/><path fill="#0f0" d="M20000 0h20000v15000H20000z"/>' +
      '<path fill="#00f" d="M0 15000h20000v15000H0z"/><path fill="#fff" d="M20000 15000h20000v15000H20000z"/></svg>'
    const data = Buffer.from(svg).toString('base64')
    const result = (await convert(page, 'a.svg', data, { settings: { maxEdge } })) as Output
    expect([result.width, result.height]).toEqual([width, height])
    expectUpright(result)
  })
}

test('scales an SVG with no viewBox instead of cropping it', async ({ page }) => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="80">' +
    '<path fill="#f00" d="M0 0h30v40H0z"/><path fill="#0f0" d="M30 0h30v40H30z"/>' +
    '<path fill="#00f" d="M0 40h30v40H0z"/><path fill="#fff" d="M30 40h30v40H30z"/></svg>'
  const data = Buffer.from(svg).toString('base64')
  const result = (await convert(page, 'a.svg', data, { settings: { maxEdge: 40 } })) as Output
  expect([result.width, result.height]).toEqual([30, 40])
  expectUpright(result)
})

test('rasterises an SVG behind a long comment', async ({ page }) => {
  const svg = `<?xml version="1.0"?><!--${'x'.repeat(1200)}-->
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 80"/>`
  const data = Buffer.from(svg).toString('base64')
  const result = (await convert(page, 'a.svg', data)) as Output
  expect([result.width, result.height]).toEqual([60, 80])
})

for (const fallback of [false, true]) {
  const where = fallback ? 'on the main thread' : 'in a worker'
  for (const part of ['avif_enc.wasm', 'avif_enc.js']) {
    test(`retries ${part} after it fails to load ${where}`, async ({ page, context }) => {
      let blocked = true
      await context.route(
        (url) => url.pathname.endsWith(`/${part}`),
        (route) => (blocked ? route.fulfill({ status: 404, body: 'gone' }) : route.continue()),
      )
      await startEngine(page, fallback)
      expect(await job(page, 'avif')).toBe(
        "The picture converter didn't load. Check your connection and try again.",
      )
      expect(await job(page, 'jpg')).toBe('image/jpeg')
      blocked = false
      expect(await job(page, 'avif')).toBe('image/avif')
    })
  }

  test(`a cancelled job gives up its slot ${where}`, async ({ page, context }) => {
    // The request is never answered, so the first job can never finish.
    await context.route(
      (url) => url.pathname.endsWith('/avif_enc.wasm'),
      () => {},
    )
    await startEngine(page, fallback)
    expect(await job(page, 'avif', 1000)).toBe('AbortError')
    expect(await job(page, 'jpg')).toBe('image/jpeg')
  })
}

test('says the converter did not load when the worker script is missing', async ({
  page,
  context,
}) => {
  let blocked = true
  await context.route(
    (url) => url.pathname.endsWith('/image.worker.ts'),
    (route) => (blocked ? route.fulfill({ status: 404 }) : route.continue()),
  )
  await startEngine(page, false)
  expect(await job(page, 'jpg')).toBe(
    "The picture converter didn't load. Check your connection and try again.",
  )
  blocked = false
  expect(await job(page, 'jpg')).toBe('image/jpeg')
})
