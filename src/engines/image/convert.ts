import { ConversionError, UNREADABLE } from '../../lib/errors'
import { sniff } from '../../lib/detect'
import { encode, type Surface } from './encode'
import { countPictures, loadHeicDecoder } from './heic'
import { cleanJpeg, keptExif } from './metadata'
import { fitWithin } from './resize'
import type { ImageResult, ImageSettings } from './types'

/** An SVG arrives already rasterised, because only the main thread can draw one. */
export type ImageSource = Blob | ImageBitmap
export type CreateSurface = (width: number, height: number) => Surface

/** Errors lose their class and fields between threads, so results travel as plain data. */
export type Reply = { ok: true; result: ImageResult } | { ok: false; message: string; log: string }

export const NOT_CONVERTED = "This picture couldn't be converted."
export const MAIN_PICTURE_ONLY =
  'This file holds several pictures, so only the main one was converted.'

interface Decoded {
  bitmap: ImageBitmap
  format: string | null
  note?: string
}

async function decode(source: ImageSource): Promise<Decoded> {
  if (!(source instanceof Blob)) return { bitmap: source, format: null }
  try {
    const format = sniff(new Uint8Array(await source.slice(0, 1024).arrayBuffer()))
    if (format !== 'heic') {
      const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
      return { bitmap, format }
    }
    // Loaded outside the decode, so a failed download isn't blamed on the file.
    const decodeHeic = await loadHeicDecoder().catch((error: unknown) => {
      throw new ConversionError(NOT_CONVERTED, String(error))
    })
    const bitmap = await decodeHeic(source)
    const several = countPictures(new Uint8Array(await source.arrayBuffer())) > 1
    return { bitmap, format, note: several ? MAIN_PICTURE_ONLY : undefined }
  } catch (error) {
    if (error instanceof ConversionError) throw error
    throw new ConversionError(UNREADABLE, String(error))
  }
}

async function convert(
  source: ImageSource,
  settings: ImageSettings,
  createSurface: CreateSurface,
): Promise<ImageResult> {
  const { bitmap, format, note } = await decode(source)
  let surface: Surface | undefined
  let blob: Blob
  let size: { width: number; height: number }
  try {
    size = fitWithin(bitmap.width, bitmap.height, settings.maxEdge)
    surface = createSurface(size.width, size.height)
    const { context } = surface
    if (settings.format === 'jpg') {
      context.fillStyle = settings.background
      context.fillRect(0, 0, size.width, size.height)
    }
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, size.width, size.height)
    bitmap.close()
    blob = await encode(surface, settings.format, settings.quality)
  } finally {
    bitmap.close()
    surface?.release()
  }

  if (settings.format === 'jpg') {
    // None of the source's tags are in the canvas; only the harmless ones are put back.
    const keep = settings.keepMetadata && (format === 'jpg' || format === 'heic')
    const exif =
      keep && source instanceof Blob
        ? await keptExif(new Uint8Array(await source.arrayBuffer()))
        : null
    const jpeg = cleanJpeg(new Uint8Array(await blob.arrayBuffer()), exif)
    blob = new Blob([jpeg], { type: blob.type })
  }
  return { blob, ...size, ...(note && { note }) }
}

export async function runConversion(
  source: ImageSource,
  settings: ImageSettings,
  createSurface: CreateSurface,
): Promise<Reply> {
  try {
    return { ok: true, result: await convert(source, settings, createSurface) }
  } catch (error) {
    return error instanceof ConversionError
      ? { ok: false, message: error.message, log: error.log }
      : { ok: false, message: NOT_CONVERTED, log: String(error) }
  }
}
