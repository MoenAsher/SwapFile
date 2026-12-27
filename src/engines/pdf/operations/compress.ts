import { PDFArray, PDFDict, PDFRef, PDFStream, type PDFContext, type PDFObject } from 'pdf-lib'
import { ALREADY_SMALL, type PdfResult } from '../types'
import { openPdf, PDF_TYPE, savePdf } from './load'
import type { Tools } from './run'

/** Removes the objects that nothing leads to from the trailer. */
function dropUnused(context: PDFContext): void {
  const { Root, Info, ID } = context.trailerInfo
  const waiting: (PDFObject | undefined)[] = [Root, Info, ID]
  const used = new Set<PDFRef>()
  while (waiting.length) {
    const object = waiting.pop()
    if (object instanceof PDFRef) {
      if (used.has(object)) continue
      used.add(object)
      waiting.push(context.lookup(object))
    } else if (object instanceof PDFDict) waiting.push(...object.values())
    else if (object instanceof PDFArray) waiting.push(...object.asArray())
    else if (object instanceof PDFStream) waiting.push(object.dict)
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!used.has(ref)) context.delete(ref)
}

export async function compressLight({ onProgress }: Tools, file: File): Promise<PdfResult> {
  const doc = await openPdf(file)
  onProgress(40)
  await doc.flush()
  dropUnused(doc.context)
  onProgress(60)
  const blob = await savePdf(doc)
  if (blob.size < file.size) return { blob }
  return { blob: new Blob([file], { type: PDF_TYPE }), note: ALREADY_SMALL }
}
