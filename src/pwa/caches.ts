// What the service worker and the pages keep in Cache Storage. Shared by both, so no DOM here.
import { ffmpegCore, PDFJS_ASSETS } from '../config'

/** The app itself, one cache per build: the build's version follows. */
export const SHELL_PREFIX = 'swapfile-shell-'
/**
 * The engines, in one cache across builds. Every address in it holds a pinned version or a hash of
 * the file, so an entry never goes stale. Raise the number only if what is stored changes shape.
 */
export const ENGINE_CACHE = 'swapfile-engines-1'

export type EngineId = 'ffmpeg-mt' | 'ffmpeg-st' | 'heic' | 'avif' | 'pdf'

const coreUrls = (threads: 'mt' | 'st') => {
  const { baseUrl, js, wasm, worker } = ffmpegCore(threads)
  return [js, wasm, ...(worker ? [worker] : [])].map((f) => baseUrl + f.file)
}

/** The pinned core's addresses. The loader caches these, after checking their SHA-256. */
export const CORE_URLS: Record<'ffmpeg-mt' | 'ffmpeg-st', string[]> = {
  'ffmpeg-mt': coreUrls('mt'),
  'ffmpeg-st': coreUrls('st'),
}

/** Built files that are too big to download before they are needed, by the start of their names. */
const ASSETS: Record<Exclude<EngineId, 'ffmpeg-mt' | 'ffmpeg-st'>, RegExp> = {
  heic: /^\/assets\/heic-to-/,
  avif: /^\/assets\/avif_enc-.*\.wasm$/,
  pdf: /^\/assets\/pdf\.worker\.min-/,
}

/** Whether the service worker keeps this path of ours in the engine cache, on first use. */
export const isEngineAsset = (path: string) =>
  path.startsWith(PDFJS_ASSETS) || Object.values(ASSETS).some((pattern) => pattern.test(path))

/** Whether cached files, given by address, are enough to run the engine without a network. */
export function hasEngine(id: EngineId, cached: string[]): boolean {
  if (id === 'ffmpeg-mt' || id === 'ffmpeg-st')
    return CORE_URLS[id].every((url) => cached.includes(url))
  const paths = new Set(cached.map((url) => new URL(url).pathname))
  // Without its fonts and character maps, pdf.js can draw a page with nothing on it.
  if (id === 'pdf' && !__PDFJS_FILES__.every((file) => paths.has(PDFJS_ASSETS + file))) return false
  return [...paths].some((path) => ASSETS[id].test(path))
}
