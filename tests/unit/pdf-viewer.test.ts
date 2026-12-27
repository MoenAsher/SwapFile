import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueue, pixelSize, toPdfError } from '../../src/engines/pdf/pdfjs'
import { ALREADY_SMALL, ENCRYPTED, TEXT_LOST } from '../../src/engines/pdf/types'
import { createPdfViewer } from '../../src/engines/pdf/viewer'
import { UNREADABLE } from '../../src/lib/errors'

const pdf = vi.hoisted(() => ({ getDocument: vi.fn() }))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  getDocument: pdf.getDocument,
  GlobalWorkerOptions: {},
  AnnotationMode: { ENABLE: 1 },
}))

// A 1x1 JPG, which pdf-lib can really embed.
const JPG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=',
  'base64',
)

/** Render tasks that finish only when the test says so, or when cancelled. */
let renders: { finish(): void; cancelled: boolean }[] = []
let canvases: { width: number; height: number }[] = []
let destroyed = 0
let instant = true

function fakeDocument(pages: number, info: object = {}) {
  const getPage = async () => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 200 * scale }),
    cleanup: vi.fn(),
    render: () => {
      let finish!: () => void
      let fail!: (reason: Error) => void
      const promise = new Promise<void>((resolve, reject) => {
        finish = resolve
        fail = reject
      })
      const render = { finish, cancelled: false }
      renders.push(render)
      if (instant) finish()
      return {
        promise,
        cancel: () => {
          render.cancelled = true
          fail(new Error('cancelled'))
        },
      }
    },
  })
  return {
    numPages: pages,
    getPage,
    getMetadata: async () => ({ info }),
    loadingTask: { destroy: async () => void destroyed++ },
  }
}

const opens = (document: object) =>
  pdf.getDocument.mockReturnValue({
    promise: Promise.resolve(document),
    destroy: async () => void destroyed++,
  })

const fails = (error: Error) =>
  pdf.getDocument.mockImplementation(() => ({
    promise: Promise.reject(error),
    destroy: async () => {},
  }))

const canvas = () => {
  const made = {
    width: 0,
    height: 0,
    toBlob: (done: (blob: Blob) => void) => done(new Blob([JPG])),
  }
  canvases.push(made)
  return made as unknown as HTMLCanvasElement
}

const file = (size = 10_000) => new File([new Uint8Array(size)], 'a.pdf')
const run = (signal = new AbortController().signal) => ({ signal, onProgress: vi.fn() })
const tick = () => new Promise((resolve) => setTimeout(resolve))

beforeEach(() => {
  renders = []
  canvases = []
  destroyed = 0
  instant = true
  vi.stubGlobal('document', { createElement: canvas })
})
afterEach(() => vi.unstubAllGlobals())

describe('pixelSize', () => {
  it('rounds points times the scale', () => {
    expect(pixelSize(595.28, 841.89, 2)).toEqual({ width: 1191, height: 1684 })
  })

  it('shrinks a page too big for a canvas, keeping its shape', () => {
    const { width, height } = pixelSize(3000, 3000, 3)
    expect(width * height).toBeLessThanOrEqual(16_777_216)
    expect(width).toBe(height)
    expect(width).toBeGreaterThan(4000)
    expect(pixelSize(20_000, 10, 1).width).toBe(16_384)
  })
})

describe('the queue', () => {
  it('runs one at a time, and low work after the rest', async () => {
    const inTurn = createQueue()
    const signal = new AbortController().signal
    const order: string[] = []
    const work = (name: string) => async () => void order.push(name)
    await Promise.all([
      inTurn(work('first'), signal),
      inTurn(work('thumbnail'), signal, true),
      inTurn(work('page'), signal),
    ])
    expect(order).toEqual(['first', 'page', 'thumbnail'])
  })

  it('rejects an aborted piece at once, and starts the next when the work has stopped', async () => {
    const inTurn = createQueue()
    const stop = new AbortController()
    let finish!: () => void
    const stuck = inTurn(() => new Promise<void>((resolve) => (finish = resolve)), stop.signal)
    const next = vi.fn(async () => {})
    const waiting = inTurn(next, new AbortController().signal)
    stop.abort()
    await expect(stuck).rejects.toMatchObject({ name: 'AbortError' })
    expect(next).not.toHaveBeenCalled()
    finish()
    await waiting
    expect(next).toHaveBeenCalled()
  })
})

describe('errors', () => {
  it('tells protected from damaged', () => {
    const password = Object.assign(new Error('No password given'), { name: 'PasswordException' })
    expect(toPdfError(password).message).toBe(ENCRYPTED)
    expect(toPdfError(new Error('unknown encryption method')).message).toBe(ENCRYPTED)
    expect(toPdfError(new Error('Invalid PDF structure.')).message).toBe(UNREADABLE)
  })

  it('refuses a PDF that needs a password, and one that only restricts', async () => {
    const viewer = createPdfViewer()
    fails(Object.assign(new Error('No password given'), { name: 'PasswordException' }))
    await expect(viewer.open(file())).rejects.toThrow(ENCRYPTED)
    opens(fakeDocument(1, { EncryptFilterName: 'Standard' }))
    await expect(viewer.open(file())).rejects.toThrow(ENCRYPTED)
    expect(destroyed).toBe(1)
  })
})

describe('thumbnails', () => {
  it('are drawn one at a time, to the longest side asked for', async () => {
    opens(fakeDocument(2))
    instant = false
    const view = await createPdfViewer().open(file())
    const [one, two] = [canvas(), canvas()]
    const drawn = [view.renderThumb(1, one, 100), view.renderThumb(2, two, 100)]
    await tick()
    expect(renders).toHaveLength(1)
    renders[0]!.finish()
    await tick()
    renders[1]!.finish()
    await Promise.all(drawn)
    expect([one.width, one.height]).toEqual([50, 100])
  })

  it('free the canvas when cancelled, and the next one is still drawn', async () => {
    opens(fakeDocument(2))
    instant = false
    const view = await createPdfViewer().open(file())
    const stop = new AbortController()
    const one = canvas()
    const cancelled = view.renderThumb(1, one, 100, stop.signal)
    const next = view.renderThumb(2, canvas(), 100)
    await tick()
    stop.abort()
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
    expect(renders[0]!.cancelled).toBe(true)
    expect(one.width).toBe(0)
    await tick()
    renders[1]!.finish()
    await next
  })

  it('stop when the view closes, which closes the document', async () => {
    opens(fakeDocument(1))
    instant = false
    const view = await createPdfViewer().open(file())
    const drawing = view.renderThumb(1, canvas(), 100)
    await tick()
    view.close()
    await expect(drawing).rejects.toMatchObject({ name: 'AbortError' })
    expect(destroyed).toBe(1)
  })
})

describe('toImages', () => {
  it('makes one picture per page, frees each canvas and closes the file', async () => {
    opens(fakeDocument(3))
    const options = run()
    const images = await createPdfViewer().toImages(file(), { format: 'png', scale: 2 }, options)
    expect(images.map((i) => i.page)).toEqual([1, 2, 3])
    expect(canvases.map((c) => [c.width, c.height])).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
    ])
    expect(options.onProgress.mock.calls.map((c) => c[0])).toEqual([33, 67, 100])
    expect(destroyed).toBe(1)
  })

  it('can be cancelled, and the viewer works afterwards', async () => {
    opens(fakeDocument(1))
    instant = false
    const viewer = createPdfViewer()
    const stop = new AbortController()
    const cancelled = viewer.toImages(file(), { format: 'jpg', scale: 1 }, run(stop.signal))
    await tick()
    stop.abort()
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
    instant = true
    await expect(viewer.toImages(file(), { format: 'jpg', scale: 1 }, run())).resolves.toHaveLength(
      1,
    )
  })

  it('is stopped by dispose', async () => {
    opens(fakeDocument(1))
    instant = false
    const viewer = createPdfViewer()
    const running = viewer.toImages(file(), { format: 'jpg', scale: 1 }, run())
    await tick()
    viewer.dispose()
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('compressStrong', () => {
  it('returns the new file when it is smaller', async () => {
    opens(fakeDocument(2))
    const input = file(100_000)
    const result = await createPdfViewer().compressStrong(input, { dpi: 96 }, run())
    expect(result.note).toBe(TEXT_LOST)
    expect(result.blob.type).toBe('application/pdf')
    expect(result.blob.size).toBeLessThan(input.size)
  })

  /** Canvases whose JPGs are padded, first at the usual quality and then at the lower one. */
  let onAsk: (count: number) => void = () => {}
  function sized(first: number, second: number) {
    onAsk = () => {}
    const asked: number[] = []
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        toBlob: (done: (blob: Blob) => void, _type: string, quality: number) => {
          asked.push(quality)
          onAsk(asked.length)
          done(new Blob([JPG, new Uint8Array(asked.length <= 2 ? first : second)]))
        },
      }),
    })
    return asked
  }

  it('tries once more at a lower quality when the first try is somewhat too big', async () => {
    opens(fakeDocument(2))
    const asked = sized(8_000, 2_000)
    const input = file(10_000)
    const result = await createPdfViewer().compressStrong(input, { dpi: 96 }, run())
    expect(asked).toEqual([0.75, 0.75, 0.5, 0.5])
    expect(result.note).toBe(TEXT_LOST)
    expect(result.blob.size).toBeLessThan(input.size)
  })

  it('gives the original back when the second try is too big as well', async () => {
    opens(fakeDocument(2))
    const asked = sized(8_000, 6_000)
    const input = file(10_000)
    const result = await createPdfViewer().compressStrong(input, { dpi: 96 }, run())
    expect(asked).toHaveLength(4)
    expect(result).toEqual({ blob: input, note: ALREADY_SMALL })
  })

  it('can be cancelled during the second try', async () => {
    opens(fakeDocument(2))
    const asked = sized(8_000, 2_000)
    const stop = new AbortController()
    // The first page of the second try.
    onAsk = (count) => count === 3 && stop.abort()
    const running = createPdfViewer().compressStrong(file(10_000), { dpi: 96 }, run(stop.signal))
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    expect(asked).toHaveLength(3)
  })

  it('returns the original when it would not be', async () => {
    opens(fakeDocument(2))
    const input = file(10)
    const result = await createPdfViewer().compressStrong(input, { dpi: 96 }, run())
    expect(result).toEqual({ blob: input, note: ALREADY_SMALL })
  })
})
