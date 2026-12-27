import { PDFDocument, type PDFImage } from 'pdf-lib'
import { sniff } from '../../../lib/detect'
import { ConversionError, UNREADABLE } from '../../../lib/errors'
import type { FromImagesSettings, PdfResult } from '../types'
import { named, savePdf } from './load'
import { pngOrientation, readJpeg } from './picture'
import type { Tools } from './run'

/** Points. */
const PAPER = { a4: [595.28, 841.89], letter: [612, 792] } as const
const SMALL_MARGIN = 18
/** 96 pixels to the inch, at 72 points to the inch. */
const POINTS_PER_PIXEL = 72 / 96
/** The largest page the PDF format allows. */
const MAX_PAGE = 14400

/** A JPG or PNG that is already upright goes in as it is. Everything else is converted first. */
async function embed(
  doc: PDFDocument,
  file: File,
  index: number,
  convert: Tools['convert'],
): Promise<PDFImage> {
  const format = sniff(new Uint8Array(await file.slice(0, 1024).arrayBuffer()))
  if (format === 'jpg') {
    const jpeg = readJpeg(new Uint8Array(await file.arrayBuffer()))
    if (jpeg.bare && jpeg.orientation <= 1 && jpeg.components !== 4) return doc.embedJpg(jpeg.bare)
  }
  if (format === 'png') {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (pngOrientation(bytes) <= 1) return doc.embedPng(bytes)
  }
  // PNG stays PNG, so that transparency survives.
  const wanted = format === 'png' ? 'png' : 'jpg'
  const converted = await convert(index, wanted)
  if (!converted.ok) throw new ConversionError(converted.message, converted.log)
  const bytes = new Uint8Array(await converted.blob.arrayBuffer())
  if (wanted === 'png') return doc.embedPng(bytes)
  const { bare } = readJpeg(bytes)
  if (!bare) throw new ConversionError(UNREADABLE, 'No picture data in the converted JPG.')
  return doc.embedJpg(bare)
}

function addPage(doc: PDFDocument, image: PDFImage, settings: FromImagesSettings): void {
  const margin = settings.margin === 'small' ? SMALL_MARGIN : 0
  let page: [width: number, height: number]
  if (settings.size === 'fit') {
    const scale = Math.min(
      POINTS_PER_PIXEL,
      (MAX_PAGE - 2 * margin) / Math.max(image.width, image.height),
    )
    page = [image.width * scale + 2 * margin, image.height * scale + 2 * margin]
  } else {
    const [short, long] = PAPER[settings.size]
    page = image.width > image.height ? [long, short] : [short, long]
  }
  const scale = Math.min(
    (page[0] - 2 * margin) / image.width,
    (page[1] - 2 * margin) / image.height,
  )
  const [width, height] = [image.width * scale, image.height * scale]
  doc.addPage(page).drawImage(image, {
    x: (page[0] - width) / 2,
    y: (page[1] - height) / 2,
    width,
    height,
  })
}

export async function fromImages(
  { onProgress, convert }: Tools,
  files: File[],
  settings: FromImagesSettings,
): Promise<PdfResult> {
  const doc = await PDFDocument.create()
  for (const [i, file] of files.entries()) {
    await named(file, async () => {
      const image = await embed(doc, file, i, convert)
      // Written now rather than at the end, so that the decoded pixels can be let go.
      await image.embed()
      addPage(doc, image, settings)
    })
    onProgress(((i + 1) / files.length) * 90)
  }
  return { blob: await savePdf(doc) }
}
