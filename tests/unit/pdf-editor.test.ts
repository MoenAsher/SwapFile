import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { ImageEngine } from '../../src/engines/image/types'
import { createPdfEditor, type PdfRunner } from '../../src/engines/pdf/editor'
import { run, type Tools } from '../../src/engines/pdf/operations/run'
import { readJpeg } from '../../src/engines/pdf/operations/picture'
import { DEFAULT_FROM_IMAGES, ENCRYPTED } from '../../src/engines/pdf/types'
import { ConversionError, UNREADABLE } from '../../src/lib/errors'

const fixture = (name: string) =>
  new File([new Uint8Array(readFileSync(`tests/fixtures/${name}`))], name)
const alpha = fixture('alpha.pdf')

/** Runs the real operations without a thread. `held` workers wait to be told. */
function setup({ held = false, images = {} as Partial<ImageEngine> } = {}) {
  const workers: {
    terminate: ReturnType<typeof vi.fn<() => void>>
    crash(error: Error): void
    tools?: Tools
    calls: number
  }[] = []
  const image = { concurrency: 1, convert: vi.fn(), dispose: vi.fn(), ...images }
  const editor = createPdfEditor({
    createImages: () => image,
    createWorker: (): PdfRunner => {
      let crash!: (error: Error) => void
      const crashed = new Promise<never>((_resolve, reject) => (crash = reject))
      crashed.catch(() => {})
      const worker: (typeof workers)[number] = { terminate: vi.fn<() => void>(), crash, calls: 0 }
      workers.push(worker)
      return {
        run: (operation, args, tools) => {
          worker.calls++
          worker.tools = tools
          return held ? new Promise(() => {}) : run(operation, args, tools)
        },
        crashed,
        terminate: worker.terminate,
      }
    },
  })
  const options = (controller = new AbortController()) => ({
    signal: controller.signal,
    onProgress: vi.fn(),
  })
  const started = (worker: number, calls = 1) =>
    vi.waitFor(() => expect(workers[worker]?.calls).toBe(calls))
  return { editor, workers, image, options, started }
}

describe('PDF editor', () => {
  it('reuses the worker, and reports progress up to 100', async () => {
    const { editor, workers, options } = setup()
    expect(workers).toHaveLength(0)
    await expect(editor.pageCount(alpha)).resolves.toBe(2)
    const merging = options()
    await editor.merge([alpha, alpha], merging)
    expect(merging.onProgress.mock.calls.flat()).toEqual([45, 90, 100])
    expect(workers).toHaveLength(1)
  })

  it('runs one call at a time, and a cancelled one gives up its place', async () => {
    const { editor, workers, options, started } = setup({ held: true })
    const first = new AbortController()
    const second = new AbortController()
    const running = editor.merge([alpha], options(first))
    const waiting = editor.merge([alpha], options(second))
    const third = editor.pageCount(alpha)
    third.catch(() => {})
    await started(0)
    second.abort()
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers[0]!.calls).toBe(1)
    first.abort()
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers[0]!.terminate).toHaveBeenCalled()
    // The next call gets a fresh worker.
    await started(1)
  })

  it('says nothing more once cancelled, and never goes backwards', async () => {
    const { editor, workers, options, started } = setup({ held: true })
    const controller = new AbortController()
    const given = options(controller)
    const job = editor.merge([alpha], given)
    await started(0)
    workers[0]!.tools!.onProgress(40)
    workers[0]!.tools!.onProgress(30)
    controller.abort()
    workers[0]!.tools!.onProgress(60)
    await expect(job).rejects.toMatchObject({ name: 'AbortError' })
    expect(given.onProgress.mock.calls).toEqual([[40]])
  })

  it('stays usable after a failure or a crash', async () => {
    const { editor, workers, options } = setup()
    await expect(editor.pageCount(fixture('encrypted.pdf'))).rejects.toThrow(ENCRYPTED)
    expect(workers[0]!.terminate).toHaveBeenCalled()
    await expect(editor.merge([alpha], options())).resolves.toHaveProperty('blob')
    expect(workers).toHaveLength(2)

    const crashing = setup({ held: true })
    const job = crashing.editor.pageCount(alpha)
    await crashing.started(0)
    crashing.workers[0]!.crash(new ConversionError('It died.'))
    await expect(job).rejects.toThrow('It died.')
    const next = crashing.editor.pageCount(alpha)
    next.catch(() => {})
    await crashing.started(1)
  })

  it('converts pictures with the image engine, at quality 90, and lets it go', async () => {
    const jpeg = readJpeg(new Uint8Array(readFileSync('tests/fixtures/photo.jpg'))).bare!
    const convert = vi.fn(async () => ({ blob: new Blob([jpeg]), width: 80, height: 60 }))
    const { editor, image, options } = setup({ images: { convert } })
    const given = options()
    await editor.fromImages([fixture('photo.heic')], DEFAULT_FROM_IMAGES, given)
    expect(convert).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'photo.heic' }),
      expect.objectContaining({ format: 'jpg', quality: 90, keepMetadata: false }),
      given.signal,
    )
    expect(image.dispose).toHaveBeenCalled()
  })

  it('names the picture the image engine could not read', async () => {
    const convert = vi.fn(async () => {
      throw new ConversionError(UNREADABLE, 'why')
    })
    const { editor, options } = setup({ images: { convert } })
    await expect(
      editor.fromImages([fixture('photo.heic')], DEFAULT_FROM_IMAGES, options()),
    ).rejects.toMatchObject({ message: `photo.heic: ${UNREADABLE}`, log: 'why' })
  })

  it('stops everything when disposed', async () => {
    const { editor, workers, options, started } = setup({ held: true })
    const job = editor.merge([alpha], options())
    await started(0)
    editor.dispose()
    await expect(job).rejects.toMatchObject({ name: 'AbortError' })
    await expect(editor.pageCount(alpha)).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers[0]!.terminate).toHaveBeenCalled()
  })
})
