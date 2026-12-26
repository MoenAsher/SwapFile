import { ConversionError } from '../../lib/errors'
import type { ImageFormat } from './types'

/** A canvas of either kind, reduced to what the pipeline needs. */
export interface Surface {
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  /** `quality` is 0 to 1. A browser that can't write `type` returns a PNG instead. */
  toBlob(type: string, quality?: number): Promise<Blob>
  release(): void
}

export const NOT_LOADED = "The picture converter didn't load. Check your connection and try again."

/** Fetches part of the converter. A failure here is not the file's fault. */
export async function loading<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    throw new ConversionError(NOT_LOADED, String(error))
  }
}

/** Keeps what loaded, and forgets a failure so that the next job tries again. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let loaded: Promise<T> | undefined
  return () =>
    (loaded ??= loading(load).catch((error: unknown) => {
      loaded = undefined
      throw error
    }))
}

const loadWebp = once(async () => {
  const { default: encodeWebp, init } = await import('@jsquash/webp/encode.js')
  // jSquash remembers a failed start; calling `init` again replaces it.
  await init()
  return encodeWebp
})

// The single-thread codec, on purpose: the threaded one starts nested workers, and an
// encode never settles if their script fails to load. The pool already runs files side by side.
const loadAvif = once(async () => {
  const [{ default: createCodec }, { defaultOptions }] = await Promise.all([
    import('@jsquash/avif/codec/enc/avif_enc.js'),
    import('@jsquash/avif/meta.js'),
  ])
  return { codec: await createCodec({ noInitialRun: true }), defaultOptions }
})

/** `quality` is 1 to 100. */
type WasmEncode = (data: ImageData, quality: number) => Promise<ArrayBuffer>
export interface WasmEncoders {
  webp: WasmEncode
  avif: WasmEncode
}

const WASM: WasmEncoders = {
  async webp(data, quality) {
    const encodeWebp = await loadWebp()
    return encodeWebp(data, { quality })
  },
  async avif(data, quality) {
    const { codec, defaultOptions } = await loadAvif()
    const pixels = new Uint8Array(data.data.buffer)
    const out = codec.encode(pixels, data.width, data.height, { ...defaultOptions, quality })
    if (!out) throw new Error('AVIF encoding failed.')
    return new Uint8Array(out).buffer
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
