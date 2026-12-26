import type { Ifd } from 'piexifjs'
import { loading } from './encode'

/** The only tags that are ever copied: when the picture was taken, and with what. */
const IMAGE_TAGS = ['Make', 'Model', 'DateTime']
const EXIF_TAGS = [
  'DateTimeOriginal',
  'DateTimeDigitized',
  'SubSecTime',
  'SubSecTimeOriginal',
  'SubSecTimeDigitized',
  'ExposureTime',
  'FNumber',
  'ExposureProgram',
  'ISOSpeedRatings',
  'ShutterSpeedValue',
  'ApertureValue',
  'ExposureBiasValue',
  'MeteringMode',
  'Flash',
  'FocalLength',
  'FocalLengthIn35mmFilm',
  'WhiteBalance',
  'LensMake',
  'LensModel',
]
/** An Exif block can't exceed one JPEG segment; this leaves room to spare. */
const MAX_BLOCK = 0x20000

/**
 * Finds `Exif\0\0` followed by a TIFF header, which is how both JPEG and HEIC store it.
 * HEIC also names an item type `Exif`, with no header after it.
 */
function findExif(b: Uint8Array): number {
  for (let i = b.indexOf(0x45); i >= 0; i = b.indexOf(0x45, i + 1)) {
    const marker = b[i + 1] === 0x78 && b[i + 2] === 0x69 && b[i + 3] === 0x66
    if (!marker || b[i + 4] !== 0 || b[i + 5] !== 0) continue
    const little = b[i + 6] === 0x49 && b[i + 7] === 0x49 && b[i + 8] === 0x2a && b[i + 9] === 0
    const big = b[i + 6] === 0x4d && b[i + 7] === 0x4d && b[i + 8] === 0 && b[i + 9] === 0x2a
    if (little || big) return i
  }
  return -1
}

function binaryString(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return text
}

function pick(from: Ifd | undefined, ids: (number | undefined)[]): Ifd {
  const kept: Ifd = {}
  for (const id of ids) if (id !== undefined && from?.[id] !== undefined) kept[id] = from[id]
  return kept
}

/**
 * Builds a fresh Exif block holding only date and camera tags from a JPG or HEIC file.
 * Returns null when there is nothing readable to keep.
 */
export async function keptExif(source: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  const at = findExif(source)
  if (at < 0) return null
  const { default: piexif } = await loading(() => import('piexifjs'))
  try {
    const found = piexif.load(binaryString(source.subarray(at, at + MAX_BLOCK)))
    const image = pick(
      found['0th'],
      IMAGE_TAGS.map((t) => piexif.ImageIFD[t]),
    )
    const exif = pick(
      found.Exif,
      EXIF_TAGS.map((t) => piexif.ExifIFD[t]),
    )
    if (!Object.keys(image).length && !Object.keys(exif).length) return null
    // The pixels are already upright.
    const orientation = piexif.ImageIFD.Orientation
    if (orientation !== undefined) image[orientation] = 1
    const block = piexif.dump({ '0th': image, Exif: exif })
    return Uint8Array.from(block, (c) => c.charCodeAt(0))
  } catch {
    // Damaged metadata must not fail the conversion; leaving it all out is the safe side.
    return null
  }
}

/**
 * Takes out the Exif and Photoshop segments that some canvases write (WebKit does), then
 * puts `exif` in, in place of the JFIF header.
 */
export function cleanJpeg(
  jpeg: Uint8Array<ArrayBuffer>,
  exif: Uint8Array<ArrayBuffer> | null,
): Uint8Array<ArrayBuffer> {
  const block = exif && exif.length + 2 <= 0xffff ? exif : null
  const parts = [jpeg.subarray(0, 2)]
  if (block) {
    const length = block.length + 2
    parts.push(new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff]), block)
  }
  let at = 2
  // Header segments only: from the start of scan (FFDA) on, the bytes are the picture.
  while (jpeg[at] === 0xff && jpeg[at + 1] !== 0xda) {
    const marker = jpeg[at + 1]
    const end = at + 2 + (((jpeg[at + 2] ?? 0) << 8) | (jpeg[at + 3] ?? 0))
    const drop = marker === 0xe1 || marker === 0xed || (marker === 0xe0 && block)
    if (!drop) parts.push(jpeg.subarray(at, end))
    at = end
  }
  parts.push(jpeg.subarray(at))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}
