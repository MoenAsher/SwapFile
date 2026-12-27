// What the viewer and strong compression share: pdf.js itself, opening, drawing and waiting in line.
import { AnnotationMode, getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { PDFJS_ASSETS } from '../../config'
import { ConversionError, UNREADABLE } from '../../lib/errors'
import { ENGINE_CACHE } from '../../pwa/caches'
import type { WorkerMessage } from '../../pwa/messages'
import { ENCRYPTED } from './types'

// A file of our own build, so the worker comes from our origin. Each open PDF gets its own worker,
// which goes when the PDF is closed.
GlobalWorkerOptions.workerSrc = workerUrl

/** iPhones draw nothing on a canvas with more pixels than this. */
const MAX_PIXELS = 16_777_216
/** Nor do browsers draw a very long thin one. */
const MAX_EDGE = 16_384

export const aborted = () => new DOMException('Cancelled.', 'AbortError')

/** Aborts when any of `parents` does. Release it when done, so that they let go of it. */
export function linked(...parents: (AbortSignal | undefined)[]) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  for (const parent of parents) {
    if (parent?.aborted) abort()
    else parent?.addEventListener('abort', abort)
  }
  return {
    signal: controller.signal,
    abort,
    release: () => parents.forEach((parent) => parent?.removeEventListener('abort', abort)),
  }
}

/** Stops waiting for `promise` when the signal aborts. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(aborted())
    if (signal.aborted) cancel()
    else signal.addEventListener('abort', cancel, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel))
  })
}

/**
 * Runs work one piece at a time. `low` work waits for everything else. Aborting rejects at once,
 * also in the line; the next piece starts when the aborted one has really stopped.
 */
export function createQueue() {
  const first: (() => void)[] = []
  const last: (() => void)[] = []
  let busy = false
  function next() {
    if (busy) return
    const start = first.shift() ?? last.shift()
    if (!start) return
    busy = true
    start()
  }
  return function inTurn<T>(work: () => Promise<T>, signal: AbortSignal, low = false): Promise<T> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(aborted())
      const line = low ? last : first
      const start = () => {
        work()
          .then(resolve, reject)
          .finally(() => {
            signal.removeEventListener('abort', cancel)
            busy = false
            next()
          })
      }
      const cancel = () => {
        const at = line.indexOf(start)
        if (at >= 0) line.splice(at, 1)
        reject(aborted())
      }
      signal.addEventListener('abort', cancel, { once: true })
      line.push(start)
      next()
    })
  }
}

/** Turns whatever pdf.js threw into what the PDF tools promise. */
export function toPdfError(error: unknown, signal?: AbortSignal): Error {
  if (signal?.aborted) return aborted()
  if (error instanceof ConversionError) return error
  const { name, message } = error instanceof Error ? error : new Error(String(error))
  if (name === 'AbortError') return aborted()
  if (name === 'PasswordException' || /encrypt/i.test(message)) {
    return new ConversionError(ENCRYPTED)
  }
  return new ConversionError(UNREADABLE, `${name}: ${message}`)
}

/**
 * Has the service worker keep everything pdf.js may ever need, about 3 MB, unless it is there. A font
 * missing offline would leave a page blank without an error.
 */
async function keepData() {
  if (!('serviceWorker' in navigator)) return
  const { active } = await navigator.serviceWorker.ready
  // Looked up each time: the user may have cleared the engines, or the last try may have failed.
  const cached = new Set((await (await caches.open(ENGINE_CACHE)).keys()).map((r) => r.url))
  // Its own script too: after a clear, Safari takes that from memory, past the service worker.
  const urls = [workerUrl, ...__PDFJS_FILES__.map((file) => PDFJS_ASSETS + file)]
    .map((path) => new URL(path, location.origin).href)
    .filter((url) => !cached.has(url))
  if (!urls.length) return
  active?.postMessage({ type: 'keep-engines', urls } satisfies WorkerMessage)
}

/** Close it with `doc.loadingTask.destroy()`, which also stops its worker. */
export async function openPdf(file: Blob, signal: AbortSignal): Promise<PDFDocumentProxy> {
  let task: ReturnType<typeof getDocument> | undefined
  try {
    const data = new Uint8Array(await abortable(file.arrayBuffer(), signal))
    task = getDocument({
      data,
      cMapUrl: `${PDFJS_ASSETS}cmaps/`,
      standardFontDataUrl: `${PDFJS_ASSETS}standard_fonts/`,
      wasmUrl: `${PDFJS_ASSETS}wasm/`,
      iccUrl: `${PDFJS_ASSETS}iccs/`,
      // The same result on every device: our stand-in fonts, not whatever is installed.
      useSystemFonts: false,
      enableXfa: false,
    })
    const doc = await abortable(task.promise, signal)
    // A PDF that only restricts printing or copying opens without a password, and is still refused.
    const { info } = await abortable(doc.getMetadata(), signal)
    if ((info as { EncryptFilterName?: string | null }).EncryptFilterName) {
      throw new ConversionError(ENCRYPTED)
    }
    if (doc.numPages < 1) throw new ConversionError(UNREADABLE, 'No pages.')
    // Only now, so that it never holds up opening the PDF. Blocked storage keeps nothing, and stops
    // nothing.
    keepData().catch(() => {})
    return doc
  } catch (error) {
    task?.destroy().catch(() => {})
    throw toPdfError(error, signal)
  }
}

export const getPage = (doc: PDFDocumentProxy, page: number, signal: AbortSignal) =>
  abortable(doc.getPage(page), signal)

/** A page's size in pixels at `scale`, made smaller if a canvas couldn't hold it. */
export function pixelSize(width: number, height: number, scale: number) {
  const [w, h] = [width * scale, height * scale]
  const fit = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)), MAX_EDGE / Math.max(w, h))
  const whole = (n: number) => Math.max(1, fit < 1 ? Math.floor(n * fit) : Math.round(n))
  return { width: whole(w), height: whole(h) }
}

type Page = Awaited<ReturnType<typeof getPage>>

/** Draws the whole page, on white, into a canvas of exactly this size. */
export async function renderPage(
  page: Page,
  canvas: HTMLCanvasElement,
  size: { width: number; height: number },
  signal: AbortSignal,
) {
  if (signal.aborted) throw aborted()
  const viewport = page.getViewport({ scale: size.width / page.getViewport({ scale: 1 }).width })
  canvas.width = size.width
  canvas.height = size.height
  const task = page.render({
    canvas,
    viewport,
    // Rounding the size to whole pixels can leave a sliver: stretch the height over it.
    transform: [1, 0, 0, size.height / viewport.height, 0, 0],
    background: '#ffffff',
    // Draws filled-in forms and notes as they look. Nothing in a PDF is ever run.
    annotationMode: AnnotationMode.ENABLE,
  })
  const cancel = () => task.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await task.promise
  } finally {
    signal.removeEventListener('abort', cancel)
    page.cleanup()
  }
}

/** One page as a picture file, and its visible size in points. The canvas is freed. */
export async function pageToBlob(
  doc: PDFDocumentProxy,
  number: number,
  scale: number,
  type: 'image/jpeg' | 'image/png',
  quality: number,
  signal: AbortSignal,
) {
  const page = await getPage(doc, number, signal)
  const { width, height } = page.getViewport({ scale: 1 })
  const canvas = document.createElement('canvas')
  try {
    await renderPage(page, canvas, pixelSize(width, height, scale), signal)
    const blob = await abortable(
      new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (made) =>
            made
              ? resolve(made)
              : reject(
                  new ConversionError(
                    "This page couldn't be drawn. The device may be short of memory.",
                    `Page ${number}: the canvas gave no file.`,
                  ),
                ),
          type,
          quality,
        ),
      ),
      signal,
    )
    return { blob, width, height }
  } finally {
    canvas.width = canvas.height = 0
  }
}
