import { ConversionError } from '../../lib/errors'
import { audioPresetFor, presetFor } from './presets'
import {
  INPUT_PATH,
  outputPath,
  type AudioFormat,
  type AudioSettings,
  type AudioStream,
  type BuildFfmpegArgs,
  type ConvertSettings,
  type CoverArt,
  type OutputDuration,
  type ProbeResult,
  type Trim,
  type VideoPathFor,
  type VideoSettings,
  type VideoStream,
} from './types'

const DEFAULT_AUDIO_KBPS = 192
const GIF_WIDTH = 480
const GIF_FPS = 12
/** Seconds decoded and thrown away before a re-encoded cut: more than a camera's keyframe gap. */
const PREROLL = 3

/** The tags that carry where a phone was, as ffmpeg names them on reading. */
const LOCATION_TAGS = [
  'location',
  'location-eng',
  'com.apple.quicktime.location.ISO6709',
  'com.apple.quicktime.location.accuracy.horizontal',
]

/**
 * `-map_metadata` keeps the recording date, which ffmpeg otherwise drops. Ogg keeps its tags on the
 * stream, so from there they are read off the sound, and location is cleared on streams as well as
 * on the file.
 */
function metadataArgs({ container, audio }: ProbeResult): string[] {
  return [
    '-map_metadata',
    container === 'ogg' && audio ? `0:s:${audio.index}` : '0',
    ...LOCATION_TAGS.flatMap((tag) => ['-metadata', `${tag}=`, '-metadata:s', `${tag}=`]),
  ]
}

const isGif = (settings: VideoSettings) => settings.format === 'gif' || settings.preset === 'gif'

/** Drops whichever ends of a trim make no sense for this clip. */
function cleanTrim(trim: Trim, duration: number | null): Trim {
  const positive = (s: number | null) => (s !== null && Number.isFinite(s) && s > 0 ? s : null)
  let start = positive(trim.start)
  if (start !== null && duration !== null && start >= duration) start = null
  const end = trim.end !== null && Number.isFinite(trim.end) && trim.end >= 0 ? trim.end : null
  if (end !== null && end <= (start ?? 0)) return { start: null, end: null }
  return { start, end }
}

export const outputDuration: OutputDuration = (probe, settings) => {
  const { start, end } = cleanTrim(settings.trim, probe.duration)
  const stop = end === null ? probe.duration : Math.min(end, probe.duration ?? end)
  return stop === null ? null : stop - (start ?? 0)
}

/** The short side to scale down to, or null when the picture keeps its size. Never enlarges. */
export function scaledShortSide(video: VideoStream, settings: VideoSettings): number | null {
  const wanted = settings.shortSide ?? presetFor(settings.preset).shortSide
  if (wanted === null || Math.min(video.width, video.height) <= wanted) return null
  return wanted - (wanted % 2)
}

/** The scale filter for that, or null. The long side follows, rounded to an even number. */
function scaleFilter(video: VideoStream, settings: VideoSettings): string | null {
  const side = scaledShortSide(video, settings)
  if (side === null) return null
  return video.height > video.width ? `scale=${side}:-2` : `scale=-2:${side}`
}

export const videoPathFor: VideoPathFor = (probe, settings) => {
  const { format, preset, shortSide, crf, fps, deinterlace } = settings
  const untouched =
    preset === 'fast' && shortSide === null && crf === null && fps === null && !deinterlace
  if (!untouched || isGif(settings) || format === 'webm') return 'encode'
  if (format === 'mkv') return 'copy'
  const codec = probe.video?.codec
  return codec === 'h264' || codec === 'hevc' ? 'copy' : 'encode'
}

/**
 * libopus refuses some surround layouts (AC-3's 5.1 among them), so those become stereo, as does a
 * layout nobody could count. It also refuses more than 256 kbit/s for each channel.
 */
function opusArgs(audio: AudioStream, kbps: number, channels: 1 | 2 | null = null): string[] {
  const out = channels ?? (audio.channels === 1 ? 1 : 2)
  const change = channels !== null || audio.channels === null || audio.channels > 2
  return [
    ...['-c:a', 'libopus', '-b:a', `${Math.min(kbps, 256 * out)}k`],
    ...(change ? ['-ac', String(out)] : []),
  ]
}

function videoSoundArgs(audio: AudioStream, settings: VideoSettings): string[] {
  const wanted = settings.audioBitrate ?? presetFor(settings.preset).audioBitrate
  if (settings.format === 'webm') return opusArgs(audio, wanted ?? DEFAULT_AUDIO_KBPS)
  const anySound = settings.format === 'mkv' && settings.preset === 'fast'
  if (wanted === null && (anySound || audio.codec === 'aac')) return ['-c:a', 'copy']
  return ['-c:a', 'aac', '-b:a', `${wanted ?? DEFAULT_AUDIO_KBPS}k`]
}

function pictureArgs(probe: ProbeResult, video: VideoStream, settings: VideoSettings): string[] {
  const { format } = settings
  const apple = format === 'mp4' || format === 'mov'
  if (videoPathFor(probe, settings) === 'copy') {
    return ['-c:v', 'copy', ...(apple && video.codec === 'hevc' ? ['-tag:v', 'hvc1'] : [])]
  }

  const scale = scaleFilter(video, settings)
  const filters: string[] = []
  if (settings.deinterlace) filters.push('yadif')
  if (scale !== null) filters.push(scale)
  // H.264 in yuv420p can't have an odd side.
  else if (format !== 'webm' && (video.width % 2 || video.height % 2)) {
    filters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2')
  }
  if (settings.fps !== null) filters.push(`fps=${settings.fps}`)

  const crf = String(settings.crf ?? presetFor(settings.preset).crf)
  const encoder =
    format === 'webm'
      ? ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1'].concat([
          '-crf',
          crf,
          '-b:v',
          '0',
        ])
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf]
  return [...(filters.length ? ['-vf', filters.join(',')] : []), ...encoder, '-pix_fmt', 'yuv420p']
}

function gifArgs(video: VideoStream, settings: VideoSettings): string[] {
  const smaller = scaleFilter(video, settings)
  const scale =
    settings.shortSide === null
      ? `scale='min(${GIF_WIDTH},iw)':-1:flags=lanczos`
      : smaller !== null && `${smaller}:flags=lanczos`
  const filters = [
    settings.deinterlace && 'yadif',
    `fps=${settings.fps ?? GIF_FPS}`,
    scale,
    'split[a][b];[a]palettegen[p];[b][p]paletteuse[v]',
  ].filter(Boolean)
  return ['-filter_complex', `[0:${video.index}]${filters.join(',')}`, '-map', '[v]']
}

function videoArgs(probe: ProbeResult, settings: VideoSettings): string[] {
  const { video, audio } = probe
  if (!video) {
    throw new ConversionError("This file has no picture, so it can't be converted as a video.")
  }
  if (isGif(settings)) return gifArgs(video, settings)

  const sound = audio && !settings.mute ? audio : null
  const apple = settings.format === 'mp4' || settings.format === 'mov'
  return [
    '-map',
    `0:${video.index}`,
    ...(sound ? ['-map', `0:${sound.index}`] : []),
    ...pictureArgs(probe, video, settings),
    ...(sound ? videoSoundArgs(sound, settings) : audio ? ['-an'] : []),
    ...(apple ? ['-movflags', '+faststart'] : []),
  ]
}

/** The sample rates each format's encoder takes. WAV and FLAC take any. */
const RATES: Partial<Record<AudioFormat, number[]>> = {
  mp3: [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000],
  m4a: [7350, 8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 64000, 88200, 96000],
  ogg: [48000],
}

/** The pictures each format can carry as a cover. The others carry none. */
const COVERS: Partial<Record<AudioFormat, string[]>> = {
  mp3: ['mjpeg', 'png', 'gif', 'bmp', 'tiff'],
  m4a: ['mjpeg', 'png', 'bmp'],
}

function coverArgs(cover: CoverArt | undefined, format: AudioFormat): string[] {
  if (!cover || !COVERS[format]?.includes(cover.codec)) return ['-vn']
  return ['-map', `0:${cover.index}`, '-c:v', 'copy', '-disposition:v:0', 'attached_pic']
}

/** The rate to ask for, or null to leave it to ffmpeg. */
function sampleRateFor(audio: AudioStream, settings: AudioSettings): number | null {
  const { format, normalise } = settings
  const holds = (rate: number) => RATES[format]?.includes(rate) ?? true
  const chosen = settings.sampleRate !== null && holds(settings.sampleRate)
  if (chosen) return settings.sampleRate
  // loudnorm hands on 192 kHz, so a rate always has to follow it.
  if (!normalise) return null
  return audio.sampleRate !== null && holds(audio.sampleRate) ? audio.sampleRate : 48000
}

function soundArgs(audio: AudioStream, settings: AudioSettings): string[] {
  const { format, preset, audioBitrate, sampleRate, normalise } = settings
  const rate = sampleRateFor(audio, settings)
  const changes = [
    ...(normalise ? ['-af', 'loudnorm'] : []),
    ...(rate === null ? [] : ['-ar', String(rate)]),
  ]
  const channels = settings.channels === null ? [] : ['-ac', String(settings.channels)]

  // Lossless: the preset and the bitrate count for nothing.
  if (format === 'wav') return ['-c:a', 'pcm_s16le', ...channels, ...changes]
  if (format === 'flac') {
    // loudnorm can hand a short clip over in one piece, too big a block for FLAC.
    const blocks = normalise ? ['-frame_size', '4096'] : []
    return ['-c:a', 'flac', ...channels, ...changes, ...blocks]
  }

  const untouched =
    preset === 'standard' &&
    audioBitrate === null &&
    settings.channels === null &&
    sampleRate === null &&
    !normalise
  if (format === 'm4a' && audio.codec === 'aac' && untouched) return ['-c:a', 'copy']

  const chosen = audioPresetFor(preset)
  const kbps = audioBitrate ?? chosen.audioBitrate
  const count = settings.channels ?? chosen.channels
  if (format === 'ogg') return [...opusArgs(audio, kbps, count), ...changes]
  return [
    ...['-c:a', format === 'mp3' ? 'libmp3lame' : 'aac', '-b:a', `${kbps}k`],
    ...(count === null ? [] : ['-ac', String(count)]),
    ...changes,
  ]
}

function audioArgs(probe: ProbeResult, settings: AudioSettings): string[] {
  const { audio, cover } = probe
  if (!audio) throw new ConversionError('This file has no sound to save.')
  return [
    '-map',
    `0:${audio.index}`,
    ...coverArgs(cover, settings.format),
    ...soundArgs(audio, settings),
    ...(settings.format === 'm4a' ? ['-movflags', '+faststart'] : []),
  ]
}

const extensionFor = (settings: ConvertSettings) =>
  settings.kind === 'video' && isGif(settings) ? 'gif' : settings.format

/** Times to the millisecond, so subtraction noise never reaches a command. */
const millis = (seconds: number) => Number(seconds.toFixed(3))

/**
 * Trim options, each side of `-i`. Seeking before it counts from the start of the clip whatever its
 * first timestamp is. In a transport stream that seek can land between keyframes, so a re-encode
 * seeks early and cuts again once it has a whole picture.
 */
function trimArgs(probe: ProbeResult, settings: ConvertSettings) {
  const { start, end } = cleanTrim(settings.trim, probe.duration)
  const encodes = settings.kind === 'video' && videoPathFor(probe, settings) === 'encode'
  const seek = start !== null && encodes ? millis(Math.max(0, start - PREROLL)) : start
  const rest = start === null || seek === null ? 0 : millis(start - seek)
  return {
    before: [...(seek ? ['-ss', String(seek)] : []), ...(end === null ? [] : ['-to', String(end)])],
    after: rest ? ['-ss', String(rest)] : [],
  }
}

export const buildFfmpegArgs: BuildFfmpegArgs = (probe, settings) => {
  const trim = trimArgs(probe, settings)
  return [
    '-hide_banner',
    '-nostdin',
    '-y',
    ...trim.before,
    '-i',
    INPUT_PATH,
    ...trim.after,
    ...(settings.kind === 'video' ? videoArgs(probe, settings) : audioArgs(probe, settings)),
    ...metadataArgs(probe),
    outputPath(extensionFor(settings)),
  ]
}
