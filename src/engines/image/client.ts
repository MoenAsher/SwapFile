import { transfer, wrap } from 'comlink'
import { ConversionError, UNREADABLE } from '../../lib/errors'
import { sniff } from '../../lib/detect'
import {
  NOT_CONVERTED,
  runConversion,
  type CreateSurface,
  type ImageSource,
  type Reply,
} from './convert'
import type { ImageWorkerApi } from './image.worker'
import type { ImageEngine, ImageResult, ImageSettings } from './types'

/** Something that runs one conversion at a time: a worker, or the main thread. */
export interface Runner {
  convert(source: ImageSource, settings: ImageSettings): Promise<Reply>
  /** Rejects if the runner dies; otherwise never settles. */
  crashed: Promise<never>
  /** Stops it. Resolves once it has really stopped using the processor. */
  terminate(): void | Promise<void>
}

export interface EngineDeps {
  /** False runs everything on the main thread, one at a time. */
  offscreen: boolean
  cores: number
  createWorker(): Runner
  rasterise(svg: Blob): Promise<ImageBitmap>
}

function createWorker(): Runner {
  const worker = new Worker(new URL('./image.worker.ts', import.meta.url), { type: 'module' })
  const api = wrap<ImageWorkerApi>(worker)
  const crashed = new Promise<never>((_resolve, reject) => {
    worker.onerror = (event) => reject(new ConversionError(NOT_CONVERTED, event.message))
    worker.onmessageerror = () => reject(new ConversionError(NOT_CONVERTED, 'Unreadable reply.'))
  })
  // A worker can also die while idle, with nobody waiting on it.
  crashed.catch(() => {})
  return {
    convert: async (source, settings) =>
      api.convert(source instanceof Blob ? source : transfer(source, [source]), settings),
    crashed,
    terminate: () => worker.terminate(),
  }
}

const domSurface: CreateSurface = (width, height) => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No 2D canvas context.')
  return {
    context,
    toBlob: (type, quality) =>
      new Promise((resolve, reject) =>
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('The canvas gave no file.'))),
          type,
          quality,
        ),
      ),
    release() {
      canvas.width = canvas.height = 0
    },
  }
}

/** The main thread can't be interrupted, so its slot stays taken until the work ends. */
function mainThreadRunner(): Runner {
  let running: Promise<unknown> = Promise.resolve()
  return {
    convert(source, settings) {
      const job = runConversion(source, settings, domSurface)
      running = job
      return job
    },
    crashed: new Promise<never>(() => {}),
    terminate: async () => void (await running),
  }
}

/** An SVG with only a viewBox has no size of its own, so give it the viewBox's. */
async function sizedSvg(svg: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const doc = new DOMParser().parseFromString(await svg.text(), 'image/svg+xml')
  const root = doc.documentElement
  if (root.localName !== 'svg') throw new Error('Not an SVG document.')
  const length = (name: string) => {
    const value = root.getAttribute(name)?.trim() ?? ''
    const unit = /^([\d.]+(?:e[+-]?\d+)?)(px|pt|pc|in|cm|mm)?$/i.exec(value)
    if (!unit) return 0
    const perUnit = { px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 }
    return Number(unit[1]) * perUnit[(unit[2]?.toLowerCase() ?? 'px') as keyof typeof perUnit]
  }
  const [, , boxWidth = 0, boxHeight = 0] = (root.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const ratio = boxWidth > 0 && boxHeight > 0 ? boxWidth / boxHeight : 0
  let width = length('width')
  let height = length('height')
  if (!width) width = height && ratio ? height * ratio : boxWidth || 300
  if (!height) height = ratio ? width / ratio : boxHeight || 150
  root.setAttribute('width', String(width))
  root.setAttribute('height', String(height))
  const text = new XMLSerializer().serializeToString(doc)
  return {
    blob: new Blob([text], { type: 'image/svg+xml' }),
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
  }
}

async function rasterise(svg: Blob): Promise<ImageBitmap> {
  const { blob, width, height } = await sizedSvg(svg)
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const surface = domSurface(width, height)
    try {
      surface.context.drawImage(image, 0, 0, width, height)
      return await createImageBitmap(surface.context.canvas)
    } finally {
      surface.release()
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}

const aborted = () => new DOMException('The conversion was cancelled.', 'AbortError')

export function createImageEngine(overrides: Partial<EngineDeps> = {}): ImageEngine {
  const deps: EngineDeps = {
    offscreen: typeof OffscreenCanvas !== 'undefined',
    cores: navigator.hardwareConcurrency || 1,
    createWorker,
    rasterise,
    ...overrides,
  }
  const concurrency = deps.offscreen ? Math.min(4, deps.cores) : 1
  const idle: Runner[] = []
  const waiting: (() => void)[] = []
  const disposal = new AbortController()
  let free = concurrency

  async function source(file: File): Promise<ImageSource> {
    let format: string | null = null
    try {
      format = sniff(new Uint8Array(await file.slice(0, 1024).arrayBuffer()))
      if (format !== 'svg') return file
      return await deps.rasterise(file)
    } catch (error) {
      // Leave an unreadable file to the decoder, which words the message.
      if (format !== 'svg') return file
      throw new ConversionError(UNREADABLE, String(error))
    }
  }

  function release() {
    const next = waiting.shift()
    if (next) next()
    else free++
  }

  /** Runs one job in the slot the caller holds, and gives the slot up afterwards. */
  async function run(
    file: File,
    settings: ImageSettings,
    cancelled: Promise<never>,
    isCancelled: () => boolean,
  ): Promise<ImageResult> {
    let runner: Runner | undefined
    let healthy = false
    try {
      const input = await Promise.race([source(file), cancelled])
      if (isCancelled()) throw aborted()
      runner = idle.pop() ?? (deps.offscreen ? deps.createWorker() : mainThreadRunner())
      const reply = await Promise.race([runner.convert(input, settings), runner.crashed, cancelled])
      if (!reply.ok) throw new ConversionError(reply.message, reply.log)
      healthy = true
      return reply.result
    } catch (error) {
      if (error instanceof ConversionError || isCancelled()) throw error
      throw new ConversionError(NOT_CONVERTED, String(error))
    } finally {
      // A failed decoder can be left broken, so only a runner that succeeded is reused.
      if (runner && healthy && !disposal.signal.aborted) idle.push(runner)
      if (runner && !healthy) void Promise.resolve(runner.terminate()).finally(release)
      else {
        if (disposal.signal.aborted) void runner?.terminate()
        release()
      }
    }
  }

  return {
    concurrency,

    async convert(file, settings, signal) {
      const signals = signal ? [signal, disposal.signal] : [disposal.signal]
      const isCancelled = () => signals.some((s) => s.aborted)
      if (isCancelled()) throw aborted()

      let cancel = () => {}
      const cancelled = new Promise<never>((_resolve, reject) => {
        cancel = () => reject(aborted())
      })
      cancelled.catch(() => {})
      signals.forEach((s) => s.addEventListener('abort', cancel))
      try {
        if (free > 0) free--
        else {
          let turn = () => {}
          const queued = new Promise<void>((resolve) => {
            turn = resolve
            waiting.push(turn)
          })
          try {
            await Promise.race([queued, cancelled])
          } catch (error) {
            // Give up the place in line, or pass on a turn that had just arrived.
            const at = waiting.indexOf(turn)
            if (at >= 0) waiting.splice(at, 1)
            else release()
            throw error
          }
        }
        return await run(file, settings, cancelled, isCancelled)
      } finally {
        signals.forEach((s) => s.removeEventListener('abort', cancel))
      }
    },

    dispose() {
      disposal.abort()
      idle.splice(0).forEach((runner) => void runner.terminate())
    },
  }
}
