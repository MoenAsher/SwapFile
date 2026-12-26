import type { ImageFormat } from './types'

/** A canvas of either kind, reduced to what the pipeline needs. */
export interface Surface {
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  /** `quality` is 0 to 1. A browser that can't write `type` returns a PNG instead. */
  toBlob(type: string, quality?: number): Promise<Blob>
  release(): void
}

/** `quality` is 1 to 100. */
type WasmEncode = (data: ImageData, quality: number) => Promise<ArrayBuffer>
export interface WasmEncoders {
  webp: WasmEncode
  avif: WasmEncode
}

const WASM: WasmEncoders = {
  async webp(data, quality) {
    const { default: encodeWebp } = await import('@jsquash/webp/encode.js')
    return encodeWebp(data, { quality })
  },
  async avif(data, quality) {
    const { default: encodeAvif } = await import('@jsquash/avif/encode.js')
    return encodeAvif(data, { quality })
  },
}

export async function encode(
  surface: Surface,
  format: ImageFormat,
  quality: number,
  wasm: WasmEncoders = WASM,
): Promise<Blob> {
  if (format === 'png') return surface.toBlob('image/png')
  if (format === 'jpg') return surface.toBlob('image/jpeg', quality / 100)
  if (format === 'webp') {
    const blob = await surface.toBlob('image/webp', quality / 100)
    // Safari can't write WebP and silently hands back a PNG.
    if (blob.type === 'image/webp') return blob
  }
  const { width, height } = surface.context.canvas
  const data = surface.context.getImageData(0, 0, width, height)
  return new Blob([await wasm[format](data, quality)], { type: `image/${format}` })
}
