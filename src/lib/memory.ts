import { outputDuration, scaledShortSide, videoPathFor } from '../engines/ffmpeg/buildFfmpegArgs'
import { audioPresetFor, presetFor } from '../engines/ffmpeg/presets'
import type { AudioSettings, ConvertSettings, ProbeResult } from '../engines/ffmpeg/types'
import type { FileKind } from './detect'
import { formatBytes } from './filenames'

const MOBILE_LIMIT = 1.2e9
const DESKTOP_LIMIT = 2e9

export interface MemoryCheck {
  inputBytes: number
  /** Expected size of the result. */
  outputBytes: number
  /** False when the engine has to copy the input into memory. */
  mounted: boolean
  /** Phone or tablet. */
  mobile: boolean
  /** navigator.deviceMemory, where the browser has it. */
  deviceMemoryGB?: number
}

export interface MemoryVerdict {
  needBytes: number
  limitBytes: number
  tooLarge: boolean
}

export function checkMemory(check: MemoryCheck): MemoryVerdict {
  const { inputBytes, outputBytes, mounted, mobile, deviceMemoryGB } = check
  const needBytes = inputBytes * (mounted ? 1 : 2) + outputBytes
  const cap = mobile ? MOBILE_LIMIT : DESKTOP_LIMIT
  const limitBytes = deviceMemoryGB ? Math.min(cap, (deviceMemoryGB * 1e9) / 2) : cap
  return { needBytes, limitBytes, tooLarge: needBytes > limitBytes }
}

/** The §7.4 warning. Leaves out the "Fast" advice when that is already the choice. */
export function tooLargeMessage(
  inputBytes: number,
  options: { mobile: boolean; fast: boolean; kind: FileKind },
): string {
  const { mobile, fast, kind } = options
  const what = kind === 'video' ? 'clip' : 'file'
  const where = mobile ? "your phone's browser" : 'this browser'
  const tryFast = fast ? '' : ` Try '${presetFor('fast').label}'${mobile ? ', or' : '.'}`
  const elsewhere = !mobile ? '' : fast ? ' Convert on a computer.' : ' convert on a computer.'
  return `This ${formatBytes(inputBytes)} ${what} may be too large for ${where}.${tryFast}${elsewhere}`
}

function soundBytes(probe: ProbeResult, settings: AudioSettings, seconds: number): number {
  const { format } = settings
  if (format !== 'wav' && format !== 'flac') {
    const kbps = settings.audioBitrate ?? audioPresetFor(settings.preset).audioBitrate
    return (kbps * 1000 * seconds) / 8
  }
  // 16-bit samples; FLAC packs them to roughly half.
  const rate = settings.sampleRate ?? probe.audio?.sampleRate ?? 48000
  const channels = settings.channels ?? probe.audio?.channels ?? 2
  const pcm = rate * channels * 2 * seconds
  return format === 'wav' ? pcm : pcm / 2
}

/**
 * A rough size for the result, for the estimate above. A video never counts for more than twice the
 * input. Sound can: an MP3 is many times bigger as WAV.
 */
export function expectedOutputBytes(
  inputBytes: number,
  probe: ProbeResult,
  settings: ConvertSettings,
): number {
  const seconds = outputDuration(probe, settings)
  const kept = seconds !== null && probe.duration ? seconds / probe.duration : 1
  let bytes = inputBytes * kept
  if (settings.kind === 'audio') {
    return Math.round(seconds === null ? bytes : soundBytes(probe, settings, seconds))
  }
  if (settings.format === 'gif' || settings.preset === 'gif') {
    bytes *= 2
  } else if (probe.video && videoPathFor(probe, settings) === 'encode') {
    const { width, height } = probe.video
    const side = scaledShortSide(probe.video, settings)
    if (side !== null) bytes *= (side / Math.min(width, height)) ** 2
    if (settings.preset === 'smaller') bytes *= 0.6
  }
  return Math.round(Math.min(bytes, inputBytes * 2))
}
