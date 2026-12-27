import { ParseSpeeds, PDFDocument } from 'pdf-lib'
import { ConversionError, UNREADABLE } from '../../../lib/errors'
import { ENCRYPTED } from '../types'

export const PDF_TYPE = 'application/pdf'

/** Any encryption is refused, also when the file opens without a password. */
export async function openPdf(file: Blob): Promise<PDFDocument> {
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch (error) {
    throw new ConversionError(UNREADABLE, String(error))
  }
  try {
    const doc = await PDFDocument.load(bytes, {
      updateMetadata: false,
      // The default pauses every 100 objects, which in a worker only costs time.
      parseSpeed: ParseSpeeds.Fastest,
    })
    if (doc.getPageCount() < 1) throw new Error('No pages.')
    return doc
  } catch (error) {
    // pdf-lib's error classes don't survive `instanceof`, so the message has to do.
    throw new ConversionError(
      String(error).includes('is encrypted') ? ENCRYPTED : UNREADABLE,
      String(error),
    )
  }
}

/** Says which of several files a failure is about. */
export async function named<T>(file: File, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const { message, log } =
      error instanceof ConversionError
        ? error
        : { message: UNREADABLE as string, log: String(error) }
    throw new ConversionError(`${file.name}: ${message}`, log)
  }
}

export async function savePdf(doc: PDFDocument): Promise<Blob> {
  const bytes = await doc.save({
    useObjectStreams: true,
    objectsPerTick: 500,
    updateFieldAppearances: false,
  })
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: PDF_TYPE })
}

/** Lets the worker send what it has to say, every few pages of a big document. */
export async function breathe(index: number): Promise<void> {
  if (index % 16 === 15) await new Promise((resolve) => setTimeout(resolve))
}
