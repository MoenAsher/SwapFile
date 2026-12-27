// Page numbers and watermarks: text laid over pages, placed as the reader sees them.
import { degrees, rgb, StandardFonts, type PDFPage } from 'pdf-lib'
import { ConversionError } from '../../../lib/errors'
import { inRanges } from '../../../lib/pageRanges'
import type { PageNumberSettings, PdfResult, WatermarkSettings } from '../types'
import { breathe, openPdf, savePdf } from './load'
import type { Tools } from './run'
import { oneLine, unsupportedCharacters } from './text'

/** Points between a page number and the edge. Smaller on very small pages. */
const NUMBER_MARGIN = 28
/** How much of the page a watermark may cover, each way. */
const WATERMARK_SPAN = 0.9

/**
 * The page as shown: what is inside its crop box, after its turn. `place` turns a point measured
 * from the bottom left of that into the page's own coordinates.
 */
function view(page: PDFPage) {
  const edges = ({ x, y, width, height }: ReturnType<PDFPage['getMediaBox']>) => ({
    left: Math.min(x, x + width),
    right: Math.max(x, x + width),
    bottom: Math.min(y, y + height),
    top: Math.max(y, y + height),
  })
  const media = edges(page.getMediaBox())
  const crop = edges(page.getCropBox())
  const left = Math.max(media.left, crop.left)
  const right = Math.min(media.right, crop.right)
  const bottom = Math.max(media.bottom, crop.bottom)
  const top = Math.min(media.top, crop.top)
  const turn = ((page.getRotation().angle % 360) + 360) % 360
  const sideways = turn === 90 || turn === 270
  return {
    turn,
    width: sideways ? top - bottom : right - left,
    height: sideways ? right - left : top - bottom,
    place(u: number, v: number) {
      if (turn === 90) return { x: right - v, y: bottom + u }
      if (turn === 180) return { x: right - u, y: top - v }
      if (turn === 270) return { x: left + v, y: top - u }
      return { x: left + u, y: bottom + v }
    },
  }
}

export async function addPageNumbers(
  { onProgress }: Tools,
  file: File,
  settings: PageNumberSettings,
): Promise<PdfResult> {
  const doc = await openPdf(file)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const [edge, side] = settings.position.split('-')
  const size = settings.fontSize
  const pages = doc.getPages()
  for (const [i, page] of pages.entries()) {
    const shown = view(page)
    const text = String(settings.start + i)
    const width = font.widthOfTextAtSize(text, size)
    const margin = Math.min(NUMBER_MARGIN, Math.min(shown.width, shown.height) * 0.05)
    const u =
      side === 'left'
        ? margin
        : side === 'right'
          ? shown.width - margin - width
          : (shown.width - width) / 2
    const v =
      edge === 'bottom'
        ? margin
        : shown.height - margin - font.heightAtSize(size, { descender: false })
    page.drawText(text, {
      ...shown.place(u, v),
      size,
      font,
      color: rgb(0, 0, 0),
      rotate: degrees(shown.turn),
    })
    onProgress(((i + 1) / pages.length) * 90)
    await breathe(i)
  }
  return { blob: await savePdf(doc) }
}

export async function watermark(
  { onProgress }: Tools,
  file: File,
  settings: WatermarkSettings,
): Promise<PdfResult> {
  const unsupported = unsupportedCharacters(settings.text)
  if (unsupported.length)
    throw new ConversionError(
      `These characters can't be used in a watermark: ${unsupported.join(' ')}`,
    )
  const text = oneLine(settings.text)
  const doc = await openPdf(file)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const angle = (settings.rotation * Math.PI) / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const pages = doc.getPages()
  const { ranges } = settings
  if (ranges && !pages.some((_, i) => inRanges(i + 1, ranges)))
    return {
      blob: file,
      note: `Nothing to mark: this PDF has ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}.`,
    }
  for (const [i, page] of pages.entries()) {
    if (settings.ranges && !inRanges(i + 1, settings.ranges)) continue
    const shown = view(page)
    const wanted = settings.fontSize
    const width = font.widthOfTextAtSize(text, wanted)
    const height = font.heightAtSize(wanted)
    const shrink = Math.min(
      1,
      (shown.width * WATERMARK_SPAN) / (Math.abs(width * cos) + Math.abs(height * sin)),
      (shown.height * WATERMARK_SPAN) / (Math.abs(width * sin) + Math.abs(height * cos)),
    )
    const size = wanted * shrink
    // From the middle of the page back to where the baseline starts.
    const along = (width * shrink) / 2
    const up = font.heightAtSize(size, { descender: false }) / 2
    page.drawText(text, {
      ...shown.place(
        shown.width / 2 - along * cos + up * sin,
        shown.height / 2 - along * sin - up * cos,
      ),
      size,
      font,
      color: rgb(0.5, 0.5, 0.5),
      opacity: settings.opacity,
      rotate: degrees(shown.turn + settings.rotation),
    })
    onProgress(((i + 1) / pages.length) * 90)
    await breathe(i)
  }
  return { blob: await savePdf(doc) }
}
