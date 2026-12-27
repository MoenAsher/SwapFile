// The PDF viewer: pdf.js, drawing one page at a time.
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  aborted,
  createQueue,
  getPage,
  linked,
  openPdf,
  pageToBlob,
  pixelSize,
  renderPage,
  toPdfError,
} from './pdfjs'
import { compressStrong } from './strong'
import type { CreatePdfViewer, PageImage, PdfRunOptions, PdfView } from './types'

const JPG_QUALITY = 0.92

export const createPdfViewer: CreatePdfViewer = () => {
  const disposed = new AbortController()
  /** One page at a time, thumbnails last. */
  const draws = createQueue()
  /** One whole file at a time. */
  const runs = createQueue()

  async function open(file: File, signal?: AbortSignal): Promise<PdfView> {
    /** Aborts when the view is closed. */
    const life = linked(disposed.signal)
    const opening = linked(life.signal, signal)
    let doc: PDFDocumentProxy
    try {
      doc = await openPdf(file, opening.signal)
    } catch (error) {
      life.release()
      throw error
    } finally {
      opening.release()
    }
    const destroy = () => {
      life.release()
      doc.loadingTask.destroy().catch(() => {})
    }
    if (life.signal.aborted) {
      destroy()
      throw aborted()
    }
    // Added before any drawing listens, but destroy() waits a tick, so drawings stop first.
    life.signal.addEventListener('abort', destroy, { once: true })

    return {
      pageCount: doc.numPages,
      async pageSize(number) {
        try {
          const page = await getPage(doc, number, life.signal)
          const { width, height } = page.getViewport({ scale: 1 })
          return { width, height }
        } catch (error) {
          throw toPdfError(error, life.signal)
        }
      },
      async renderThumb(number, canvas, maxEdge, cancel) {
        const job = linked(life.signal, cancel)
        try {
          await draws(
            async () => {
              const page = await getPage(doc, number, job.signal)
              const { width, height } = page.getViewport({ scale: 1 })
              const size = pixelSize(width, height, maxEdge / Math.max(width, height))
              await renderPage(page, canvas, size, job.signal)
            },
            job.signal,
            true,
          )
        } catch (error) {
          canvas.width = canvas.height = 0
          throw toPdfError(error, job.signal)
        } finally {
          job.release()
        }
      },
      close: life.abort,
    }
  }

  /** Opens the file for the length of one run, in the run's turn. */
  async function withFile<T>(
    file: File,
    options: PdfRunOptions,
    work: (doc: PDFDocumentProxy, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const run = linked(disposed.signal, options.signal)
    try {
      return await runs(async () => {
        const doc = await openPdf(file, run.signal)
        try {
          return await work(doc, run.signal)
        } finally {
          doc.loadingTask.destroy().catch(() => {})
        }
      }, run.signal)
    } catch (error) {
      throw toPdfError(error, run.signal)
    } finally {
      run.release()
    }
  }

  return {
    open,
    toImages: (file, { format, scale }, options) =>
      withFile(file, options, async (doc, signal) => {
        const type = format === 'png' ? 'image/png' : 'image/jpeg'
        const images: PageImage[] = []
        for (let page = 1; page <= doc.numPages; page++) {
          const { blob } = await draws(
            () => pageToBlob(doc, page, scale, type, JPG_QUALITY, signal),
            signal,
          )
          images.push({ page, blob })
          if (signal.aborted) throw aborted()
          options.onProgress(Math.round((page / doc.numPages) * 100))
        }
        return images
      }),
    compressStrong: (file, settings, options) =>
      withFile(file, options, (doc, signal) =>
        compressStrong(doc, file, settings, { ...options, signal }, draws),
      ),
    dispose: () => disposed.abort(),
  }
}
