// Contract between the image engine and everything that uses it. Types only.

export type ImageFormat = 'jpg' | 'png' | 'webp' | 'avif'

export interface ImageSettings {
  format: ImageFormat
  /** 1 to 100. Ignored for PNG. */
  quality: number
  /** Longest side in pixels, or null to keep the original size. Never enlarges. */
  maxEdge: number | null
  /** "#rrggbb", painted behind transparent areas when the output is JPG. */
  background: string
  /** Keep date and camera tags. JPG output only. Location is removed either way. */
  keepMetadata: boolean
}

export const DEFAULT_IMAGE_SETTINGS: ImageSettings = {
  format: 'jpg',
  quality: 85,
  maxEdge: null,
  background: '#ffffff',
  keepMetadata: false,
}

export interface ImageResult {
  blob: Blob
  width: number
  height: number
  /** One plain sentence for the file row, e.g. when only the main picture was converted. */
  note?: string
}

export interface ImageEngine {
  /**
   * Converts one file. Several calls may run at once, up to `concurrency`; the caller limits them.
   * Rejects with ConversionError, or with an AbortError DOMException when `signal` aborts.
   */
  convert(file: File, settings: ImageSettings, signal?: AbortSignal): Promise<ImageResult>
  readonly concurrency: number
  /** Stops all workers. The engine can't be used afterwards. */
  dispose(): void
}

/** Exported from `engines/image/client.ts`. */
export type CreateImageEngine = () => ImageEngine
