// Operations that move pages from one document into another.
import { degrees, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib'
import { ConversionError } from '../../../lib/errors'
import { rangeLabel, type PageRange } from '../../../lib/pageRanges'
import type { PagePlan, PdfPart, PdfResult, SplitMode } from '../types'
import { breathe, named, openPdf, savePdf } from './load'
import type { Tools } from './run'

const name = (key: string) => PDFName.of(key)

/**
 * A copied page doesn't bring the form that owns its fields, so what is filled in is drawn onto
 * the page itself.
 */
async function flattened(file: File, doc: PDFDocument): Promise<PDFDocument> {
  if (!doc.catalog.has(name('AcroForm'))) return doc
  try {
    const form = doc.getForm()
    const blank = doc.context.register(
      doc.context.stream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 0, 0] }),
    )
    for (const field of form.getFields())
      for (const widget of field.acroField.getWidgets()) {
        // Flattening would otherwise show fields that are hidden on screen (flags 2 and 32).
        const flags = widget.dict.lookup(name('F'))
        if (flags instanceof PDFNumber && flags.asNumber() & (2 | 32))
          widget.setNormalAppearance(blank)
      }
    form.flatten()
    await doc.flush()
    return doc
  } catch {
    // A form pdf-lib can't draw: its fields are copied as they are, appearances and all.
    return openPdf(file)
  }
}

/**
 * Cuts the references from a page to other pages. A copy would take those pages along, so that a
 * deleted page stayed in the file. Links within the document don't survive copying anyway.
 */
function detach(doc: PDFDocument): void {
  for (const page of doc.getPages()) {
    page.node.delete(name('B'))
    const annotations = page.node.lookup(name('Annots'))
    if (!(annotations instanceof PDFArray)) continue
    for (let i = 0; i < annotations.size(); i++) {
      const annotation = annotations.lookup(i)
      if (!(annotation instanceof PDFDict)) continue
      annotation.delete(name('P'))
      if (annotation.lookup(name('Subtype')) !== name('Link')) continue
      annotation.delete(name('Dest'))
      const action = annotation.lookup(name('A'))
      if (action instanceof PDFDict && action.lookup(name('S')) === name('GoTo'))
        annotation.delete(name('A'))
    }
  }
}

async function openForCopying(file: File): Promise<PDFDocument> {
  const doc = await flattened(file, await openPdf(file))
  detach(doc)
  return doc
}

async function append(to: PDFDocument, from: PDFDocument, indices: number[]) {
  const pages = await to.copyPages(from, indices)
  for (const [i, page] of pages.entries()) {
    to.addPage(page)
    await breathe(i)
  }
  return pages
}

export async function merge({ onProgress }: Tools, files: File[]): Promise<PdfResult> {
  const merged = await PDFDocument.create()
  for (const [i, file] of files.entries()) {
    await named(file, async () => {
      const source = await openForCopying(file)
      await append(merged, source, source.getPageIndices())
    })
    onProgress(((i + 1) / files.length) * 90)
  }
  return { blob: await savePdf(merged) }
}

function parts(mode: SplitMode, pageCount: number): PageRange[] {
  if (mode.by === 'ranges') return mode.ranges
  const size = Math.max(1, Math.floor(mode.pages))
  return Array.from({ length: Math.ceil(pageCount / size) }, (_, i) => [
    i * size + 1,
    Math.min((i + 1) * size, pageCount),
  ])
}

export async function split(
  { onProgress }: Tools,
  file: File,
  mode: SplitMode,
): Promise<PdfPart[]> {
  const source = await openForCopying(file)
  const ranges = parts(mode, source.getPageCount())
  const made: PdfPart[] = []
  for (const [i, range] of ranges.entries()) {
    const [from, to] = range
    const doc = await PDFDocument.create()
    await append(
      doc,
      source,
      Array.from({ length: to - from + 1 }, (_, n) => from - 1 + n),
    )
    made.push({ label: rangeLabel(range), blob: await savePdf(doc) })
    onProgress(((i + 1) / ranges.length) * 100)
  }
  return made
}

export async function organize(
  { onProgress }: Tools,
  file: File,
  plan: PagePlan[],
): Promise<PdfResult> {
  if (!plan.length) throw new ConversionError('Keep at least one page.')
  const source = await openForCopying(file)
  onProgress(30)
  const doc = await PDFDocument.create()
  const pages = await append(
    doc,
    source,
    plan.map(({ page }) => page - 1),
  )
  for (const [i, page] of pages.entries()) {
    const turned = page.getRotation().angle + (plan[i]?.turn ?? 0)
    page.setRotation(degrees(((turned % 360) + 360) % 360))
  }
  onProgress(70)
  return { blob: await savePdf(doc) }
}
