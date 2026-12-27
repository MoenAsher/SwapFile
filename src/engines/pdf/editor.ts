import { proxy, wrap } from 'comlink'
import { ConversionError } from '../../lib/errors'
import { createImageEngine } from '../image/client'
import { DEFAULT_IMAGE_SETTINGS, type ImageEngine } from '../image/types'
import type { Args, Converted, Operation, Reply, Tools, Value } from './operations/run'
import type { PdfWorkerApi } from './pdf.worker'
import type { PdfEditor, PdfRunOptions } from './types'

const NOT_LOADED = "The PDF tools couldn't be downloaded. Check your connection and try again."
const STOPPED = "This PDF couldn't be processed. It may be too large for this device."

/** A worker that runs one operation at a time. */
export interface PdfRunner {
  run<K extends Operation>(operation: K, args: Args<K>, tools: Tools): Promise<Reply<K>>
  /** Rejects if the worker dies; otherwise never settles. */
  crashed: Promise<never>
  terminate(): void
}

export interface PdfEditorDeps {
  createWorker(): PdfRunner
  createImages(): ImageEngine
}

function createWorker(): PdfRunner {
  const worker = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' })
  const api = wrap<PdfWorkerApi>(worker)
  const crashed = new Promise<never>((_resolve, reject) => {
    // Only an exception in the worker gives an ErrorEvent. A script that never loaded doesn't.
    worker.onerror = (event) =>
      reject(
        event instanceof ErrorEvent
          ? new ConversionError(STOPPED, event.message)
          : new ConversionError(NOT_LOADED, 'The worker script did not load.'),
      )
    worker.onmessageerror = () => reject(new ConversionError(STOPPED, 'Unreadable reply.'))
  })
  // A worker can also die while idle, with nobody waiting on it.
  crashed.catch(() => {})
  return {
    run: <K extends Operation>(operation: K, args: Args<K>, { onProgress, convert }: Tools) =>
      api.run(operation, args, proxy(onProgress), proxy(convert)) as Promise<unknown> as Promise<
        Reply<K>
      >,
    crashed,
    terminate: () => worker.terminate(),
  }
}

const aborted = () => new DOMException('The PDF job was cancelled.', 'AbortError')

export function createPdfEditor(overrides: Partial<PdfEditorDeps> = {}): PdfEditor {
  const deps: PdfEditorDeps = { createWorker, createImages: createImageEngine, ...overrides }
  const disposal = new AbortController()
  let worker: PdfRunner | undefined
  /** Settles when every call made so far has finished. */
  let queue = Promise.resolve()

  async function call<K extends Operation>(
    operation: K,
    args: Args<K>,
    { signal, onProgress }: Partial<PdfRunOptions> = {},
    images: File[] = [],
  ): Promise<Value<K>> {
    const signals = signal ? [signal, disposal.signal] : [disposal.signal]
    const isCancelled = () => signals.some((s) => s.aborted)
    if (isCancelled()) throw aborted()

    let cancel = () => {}
    const cancelled = new Promise<never>((_resolve, reject) => {
      cancel = () => reject(aborted())
    })
    cancelled.catch(() => {})
    signals.forEach((s) => s.addEventListener('abort', cancel))

    const before = queue
    let finish = () => {}
    const finished = new Promise<void>((resolve) => (finish = resolve))
    queue = before.then(() => finished)

    let pictures: ImageEngine | undefined
    let percent = 0
    let healthy = false
    let runner: PdfRunner | undefined
    const tools: Tools = {
      onProgress(next) {
        if (isCancelled() || next <= percent) return
        percent = Math.min(100, next)
        onProgress?.(percent)
      },
      async convert(index, format): Promise<Converted> {
        try {
          pictures ??= deps.createImages()
          const settings = { ...DEFAULT_IMAGE_SETTINGS, format, quality: 90 }
          const { blob } = await pictures.convert(images[index]!, settings, signal)
          return { ok: true, blob }
        } catch (error) {
          const { message, log = String(error) } = error as ConversionError
          return { ok: false, message, log }
        }
      },
    }
    try {
      await Promise.race([before, cancelled])
      if (isCancelled()) throw aborted()
      runner = worker ??= deps.createWorker()
      const reply = await Promise.race([
        runner.run(operation, args, tools),
        runner.crashed,
        cancelled,
      ])
      if (!reply.ok) throw new ConversionError(reply.message, reply.log)
      healthy = true
      tools.onProgress(100)
      return reply.value
    } catch (error) {
      if (error instanceof ConversionError || isCancelled()) throw error
      throw new ConversionError(STOPPED, String(error))
    } finally {
      // A worker that failed or was interrupted may be left in any state, so it isn't reused.
      if (runner && !healthy) {
        runner.terminate()
        if (worker === runner) worker = undefined
      }
      pictures?.dispose()
      signals.forEach((s) => s.removeEventListener('abort', cancel))
      finish()
    }
  }

  return {
    pageCount: (file, signal) => call('pageCount', [file], { signal }),
    merge: (files, options) => call('merge', [files], options),
    split: (file, mode, options) => call('split', [file, mode], options),
    organize: (file, pages, options) => call('organize', [file, pages], options),
    fromImages: (images, settings, options) =>
      call('fromImages', [images, settings], options, images),
    addPageNumbers: (file, settings, options) => call('addPageNumbers', [file, settings], options),
    watermark: (file, settings, options) => call('watermark', [file, settings], options),
    compressLight: (file, options) => call('compressLight', [file], options),
    dispose() {
      disposal.abort()
      worker?.terminate()
      worker = undefined
    },
  }
}
