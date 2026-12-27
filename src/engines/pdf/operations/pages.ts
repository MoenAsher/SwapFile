// Operations that move pages from one document into another.
import { degrees, PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { ConversionError } from '../../../lib/errors'
import { rangeLabel, type PageRange } from '../../../lib/pageRanges'
import type { PagePlan, PdfPart, PdfResult, SplitMode } from '../types'
import { adoptFields, flattenForm } from './forms'
import { breathe, named, openPdf, savePdf } from './load'
import { narrowResources } from './resources'
import type { Tools } from './run'

const name = (key: string) => PDFName.of(key)
/** Actions that name nothing inside the document. Others can lead to a page. */
const HARMLESS = ['URI', 'GoToR', 'Launch', 'Named'].map(name)

/**
 * Cuts the references from a page to other pages. A copy would take those pages along, so that a
 * deleted page stayed in the file. Links within the document don't survive copying anyway.
 */
function detach(doc: PDFDocument): void {
  for (const page of doc.getPages()) {
    page.node.delete(name('B'))
    page.node.delete(name('AA'))
    const annotations = page.node.lookup(name('Annots'))
    if (!(annotations instanceof PDFArray)) continue
    for (let i = 0; i < annotations.size(); i++) {
      const annotation = annotations.lookup(i)
      if (!(annotation instanceof PDFDict)) continue
      for (const key of ['P', 'Dest', 'AA', 'PA']) annotation.delete(name(key))
      const action = annotation.lookup(name('A'))
      const type = action instanceof PDFDict ? action.lookup(name('S')) : undefined
      if (action instanceof PDFDict && type instanceof PDFName && HARMLESS.includes(type))
        action.delete(name('Next'))
      else annotation.delete(name('A'))
    }
  }
}

async function openForCopying(file: File): Promise<PDFDocument> {
  const doc = await openPdf(file)
  await flattenForm(doc)
  detach(doc)
  return doc
}

/** For when pages get left behind: a kept page brings only what it uses. */
function narrow(doc: PDFDocument, indices: Iterable<number>): void {
  for (const i of new Set(indices)) narrowResources(doc.getPage(i))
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
  adoptFields(merged)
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
  narrow(source, source.getPageIndices())
  const made: PdfPart[] = []
  for (const [i, range] of ranges.entries()) {
    const [from, to] = range
    const doc = await PDFDocument.create()
    await append(
      doc,
      source,
      Array.from({ length: to - from + 1 }, (_, n) => from - 1 + n),
    )
    adoptFields(doc)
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
  const indices = plan.map(({ page }) => page - 1)
  narrow(source, indices)
  const doc = await PDFDocument.create()
  const pages = await append(doc, source, indices)
  for (const [i, page] of pages.entries()) {
    const turned = page.getRotation().angle + (plan[i]?.turn ?? 0)
    page.setRotation(degrees(((turned % 360) + 360) % 360))
  }
  adoptFields(doc)
  onProgress(70)
  return { blob: await savePdf(doc) }
}
