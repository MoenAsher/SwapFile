// Strong compression: every page becomes one JPG. The text goes with it.
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { aborted, pageToBlob, type createQueue } from './pdfjs'
import { ALREADY_SMALL, TEXT_LOST } from './types'
import type { PdfResult, PdfRunOptions, StrongSettings } from './types'

const QUALITY = 0.75
/** For when that isn't smaller: Safari's JPGs are bigger than Chrome's at the same setting. */
const SECOND_QUALITY = 0.5
/** Beyond this, the second try would only take time. */
const HOPELESS = 2.5

export async function compressStrong(
  doc: PDFDocumentProxy,
  file: File,
  settings: StrongSettings,
  options: PdfRunOptions,
  inTurn: ReturnType<typeof createQueue>,
): Promise<PdfResult> {
  let bytes = await rebuild(doc, settings, QUALITY, options, inTurn)
  if (bytes.length >= file.size && bytes.length < file.size * HOPELESS)
    // The bar stays where it is.
    bytes = await rebuild(doc, settings, SECOND_QUALITY, { ...options, onProgress() {} }, inTurn)
  options.onProgress(100)
  return bytes.length < file.size
    ? { blob: new Blob([bytes], { type: 'application/pdf' }), note: TEXT_LOST }
    : { blob: file, note: ALREADY_SMALL }
}

async function rebuild(
  doc: PDFDocumentProxy,
  { dpi }: StrongSettings,
  quality: number,
  { signal, onProgress }: PdfRunOptions,
  inTurn: ReturnType<typeof createQueue>,
): Promise<Uint8Array<ArrayBuffer>> {
  const { PDFDocument } = await import('pdf-lib')
  const out = await PDFDocument.create()
  for (let number = 1; number <= doc.numPages; number++) {
    const { blob, width, height } = await inTurn(
      () => pageToBlob(doc, number, dpi / 72, 'image/jpeg', quality, signal),
      signal,
    )
    const picture = await out.embedJpg(await blob.arrayBuffer())
    out.addPage([width, height]).drawImage(picture, { x: 0, y: 0, width, height })
    if (signal.aborted) throw aborted()
    onProgress(Math.round((number / doc.numPages) * 95))
  }
  const bytes = (await out.save()) as Uint8Array<ArrayBuffer>
  if (signal.aborted) throw aborted()
  return bytes
}
