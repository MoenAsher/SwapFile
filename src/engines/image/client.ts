import { transfer, wrap } from 'comlink'
import { ConversionError, UNREADABLE } from '../../lib/errors'
import { detectFile } from '../../lib/detect'
import {
  NOT_CONVERTED,
  runConversion,
  type CreateSurface,
  type ImageSource,
  type Reply,
} from './convert'
import { NOT_LOADED } from './encode'
import { fitWithin } from './resize'
import type { ImageWorkerApi } from './image.worker'
import type { ImageEngine, ImageResult, ImageSettings } from './types'

/** Something that runs one conversion at a time: a worker, or the main thread. */
export interface Runner {
  convert(source: ImageSource, settings: ImageSettings): Promise<Reply>
  /** Rejects if the runner dies; otherwise never settles. */
  crashed: Promise<never>
  /** Stops it, as far as it can be stopped. */
  terminate(): void
}

export interface EngineDeps {
  /** False runs everything on the main thread, one at a time. */
  offscreen: boolean
  cores: number
  createWorker(): Runner
  /** Draws an SVG at the size it will be converted at. */
  rasterise(svg: Blob, maxEdge: number | null): Promise<ImageBitmap>
}

function createWorker(): Runner {
  const worker = new Worker(new URL('./image.worker.ts', import.meta.url), { type: 'module' })
  const api = wrap<ImageWorkerApi>(worker)
  const crashed = new Promise<never>((_resolve, reject) => {
    // Only an exception in the worker gives an ErrorEvent. A script that never loaded doesn't.
    worker.onerror = (event) =>
      reject(
        event instanceof ErrorEvent
          ? new ConversionError(NOT_CONVERTED, event.message)
          : new ConversionError(NOT_LOADED, 'The worker script did not load.'),
      )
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

/**
 * The main thread can't be interrupted. An abandoned job runs on unheard, but it never
 * keeps the slot: a later job must be able to start.
 */
function mainThreadRunner(): Runner {
  return {
    convert: (source, settings) => runConversion(source, settings, domSurface),
    crashed: new Promise<never>(() => {}),
    terminate() {},
  }
}

/** The longest side of an SVG that has no size of its own, unless a smaller one is asked for. */
const SVG_MAX_EDGE = 4096

/** Rewrites an SVG to draw at the size it will be converted at. */
async function sizedSvg(
  svg: Blob,
  maxEdge: number | null,
): Promise<{ blob: Blob; width: number; height: number }> {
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
  const sizeless = !width && !height
  if (!width) width = height && ratio ? height * ratio : boxWidth || 300
  if (!height) height = ratio ? width / ratio : boxHeight || 150
  // Without a viewBox, a smaller width and height would crop instead of scaling.
  if (!ratio) root.setAttribute('viewBox', `0 0 ${width} ${height}`)
  const size = fitWithin(
    Math.max(1, Math.round(width)),
    Math.max(1, Math.round(height)),
    maxEdge ?? (sizeless ? SVG_MAX_EDGE : null),
  )
  root.setAttribute('width', String(size.width))
  root.setAttribute('height', String(size.height))
  const text = new XMLSerializer().serializeToString(doc)
  return { blob: new Blob([text], { type: 'image/svg+xml' }), ...size }
}

async function rasterise(svg: Blob, maxEdge: number | null): Promise<ImageBitmap> {
  const { blob, width, height } = await sizedSvg(svg, maxEdge)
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
  const offscreen = overrides.offscreen ?? typeof OffscreenCanvas !== 'undefined'
  const deps: EngineDeps = {
    offscreen,
    cores: navigator.hardwareConcurrency || 1,
    createWorker: offscreen ? createWorker : mainThreadRunner,
    rasterise,
    ...overrides,
  }
  const concurrency = deps.offscreen ? Math.min(4, deps.cores) : 1
  const idle: Runner[] = []
  const waiting: (() => void)[] = []
  const disposal = new AbortController()
  let free = concurrency

  async function source(file: File, maxEdge: number | null): Promise<ImageSource> {
    // The same judgement that accepted the file, so a late `<svg` tag still counts.
    if ((await detectFile(file)).format !== 'svg') return file
    try {
      return await deps.rasterise(file, maxEdge)
    } catch (error) {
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
      const input = await Promise.race([source(file, settings.maxEdge), cancelled])
      if (isCancelled()) throw aborted()
      runner = idle.pop() ?? deps.createWorker()
      const reply = await Promise.race([runner.convert(input, settings), runner.crashed, cancelled])
      if (!reply.ok) throw new ConversionError(reply.message, reply.log)
      healthy = true
      return reply.result
    } catch (error) {
      if (error instanceof ConversionError || isCancelled()) throw error
      throw new ConversionError(NOT_CONVERTED, String(error))
    } finally {
      // A failed decoder can be left broken, so only a runner that succeeded is reused.
      if (healthy && runner && !disposal.signal.aborted) idle.push(runner)
      else runner?.terminate()
      release()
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
      idle.splice(0).forEach((runner) => runner.terminate())
    },
  }
}
