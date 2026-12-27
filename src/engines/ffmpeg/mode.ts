import { FFMPEG_CORE_VERSION } from '../../config'
import type { EngineMode } from './types'

/** In localStorage once threads have failed to start on this device. */
export const SINGLE_THREAD_KEY = `ffmpeg-single-thread:${FFMPEG_CORE_VERSION}`

/** The mode this page would convert in, without starting the engine to find out. */
export function expectedMode(): EngineMode {
  let failed = false
  try {
    failed = localStorage.getItem(SINGLE_THREAD_KEY) !== null
  } catch {
    // Blocked storage remembers nothing.
  }
  return crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined' && !failed ? 'mt' : 'st'
}
