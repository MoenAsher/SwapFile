import {
  INPUT_PATH,
  type AudioStream,
  type CoverArt,
  type ProbeResult,
  type VideoStream,
} from './types'

export const FFPROBE_ARGS = [
  '-v',
  'error',
  '-print_format',
  'json',
  '-show_format',
  '-show_streams',
  INPUT_PATH,
]
/**
 * With no output, ffmpeg describes the file and exits with 1. Core 0.12 keeps ffprobe's quieter
 * log level until told otherwise.
 */
export const FALLBACK_ARGS = ['-hide_banner', '-v', 'info', '-i', INPUT_PATH]

/** Both readers round alike, so they give the same answer. */
const round = (value: number) => Math.round(value * 100) / 100
const positive = (value: number): number | null =>
  Number.isFinite(value) && value > 0 ? value : null

/** A quarter turn swaps the sides. Phones store upright clips lying down, with a turn noted. */
function shown(width: number, height: number, rotation = 0) {
  const sideways = Math.abs((Math.abs(rotation) % 180) - 90) < 1
  return sideways ? { width: height, height: width } : { width, height }
}

interface FfprobeStream {
  index?: number
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  r_frame_rate?: string
  field_order?: string
  sample_rate?: string
  channels?: number
  disposition?: { attached_pic?: number }
  side_data_list?: { rotation?: number }[]
}

interface FfprobeOutput {
  streams?: FfprobeStream[]
  format?: { format_name?: string; duration?: string }
}

function rate(fraction: string | undefined): number | null {
  const [top, bottom = 1] = (fraction ?? '').split('/').map(Number)
  const value = positive((top ?? 0) / bottom)
  return value === null ? null : round(value)
}

/** Null when the output isn't something that can be trusted. */
export function parseFfprobe(json: string): ProbeResult | null {
  let output: FfprobeOutput
  try {
    output = JSON.parse(json) as FfprobeOutput
  } catch {
    return null
  }
  const { streams, format } = output ?? {}
  if (!Array.isArray(streams) || !format?.format_name) return null

  const picture = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const sound = streams.find((s) => s.codec_type === 'audio')
  const attached = streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic)
  let video: VideoStream | null = null
  if (picture) {
    const { index, codec_name: codec, width, height, field_order: order } = picture
    if (index === undefined || !codec || !width || !height) return null
    video = {
      index,
      codec,
      ...shown(width, height, picture.side_data_list?.find((d) => d.rotation)?.rotation),
      fps: rate(picture.avg_frame_rate) ?? rate(picture.r_frame_rate),
      interlaced: ['tt', 'bb', 'tb', 'bt'].includes(order ?? ''),
    }
  }
  let audio: AudioStream | null = null
  if (sound) {
    if (sound.index === undefined || !sound.codec_name) return null
    audio = {
      index: sound.index,
      codec: sound.codec_name,
      sampleRate: positive(Number(sound.sample_rate)),
      channels: positive(Number(sound.channels)),
    }
  }
  const duration = positive(Number(format.duration))
  return {
    container: format.format_name,
    duration: duration === null ? null : round(duration),
    video,
    audio,
    ...(attached?.index !== undefined &&
      attached.codec_name && { cover: { index: attached.index, codec: attached.codec_name } }),
  }
}

const LAYOUTS: Record<string, number> = { mono: 1, stereo: 2, downmix: 2, quad: 4 }

/** "stereo", "5.1", "3 channels" and the like. */
function channelCount(layout: string): number | null {
  const counted = /^(\d+) channels/.exec(layout)
  if (counted) return Number(counted[1])
  const surround = /^(\d+)\.(\d+)/.exec(layout)
  if (surround) return Number(surround[1]) + Number(surround[2])
  return LAYOUTS[layout] ?? null
}

/** Drops bracketed notes, nested ones too: they hold commas that aren't separators. */
function withoutNotes(text: string): string {
  const next = text.replace(/\s*\([^()]*\)/g, '')
  return next === text ? text : withoutNotes(next)
}

/** Reads what `ffmpeg -i` logs about a file. Null when it couldn't open it. */
export function parseProbeLog(lines: readonly string[]): ProbeResult | null {
  let container: string | null = null
  let duration: number | null = null
  let video: VideoStream | null = null
  let audio: AudioStream | null = null
  let cover: CoverArt | undefined
  /** Whether the lines being read describe the video found. */
  let inVideo = false

  for (const line of lines) {
    const input = /^Input #0, (.+), from /.exec(line)
    if (input) container = input[1] ?? null
    if (!container) continue

    const length = /^\s*Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(line)
    if (length) {
      duration = positive(
        round(Number(length[1]) * 3600 + Number(length[2]) * 60 + Number(length[3])),
      )
    }

    const stream = /^\s*Stream #0:(\d+)(?:\[\w+\])?(?:\([^)]*\))?: (Video|Audio): (.*)$/.exec(line)
    if (!stream) {
      // Older versions write it as one word.
      const turn = /^\s*display ?matrix: rotation of (-?[\d.]+) degrees/i.exec(line)
      if (turn && video && inVideo) {
        const stored: VideoStream = video
        video = { ...stored, ...shown(stored.width, stored.height, Number(turn[1])) }
        inVideo = false
      }
      continue
    }
    inVideo = false
    const [, index, kind, rest = ''] = stream
    const plain = withoutNotes(rest)
    const codec = /^\w+/.exec(plain)?.[0]
    if (!codec) continue

    if (kind === 'Video') {
      if (rest.includes('(attached pic)')) {
        cover ??= { index: Number(index), codec }
        continue
      }
      const size = /, (\d+)x(\d+)\b/.exec(plain)
      if (video || !size) continue
      inVideo = true
      const fps = / ([\d.]+) fps\b/.exec(plain) ?? / ([\d.]+) tbr\b/.exec(plain)
      video = {
        index: Number(index),
        codec,
        width: Number(size[1]),
        height: Number(size[2]),
        fps: positive(Number(fps?.[1])),
        interlaced: /\b(top|bottom)( coded)? first\b/.test(rest),
      }
    } else if (!audio) {
      const sound = /, (\d+) Hz, ([^,]+)/.exec(plain)
      audio = {
        index: Number(index),
        codec,
        sampleRate: positive(Number(sound?.[1])),
        channels: channelCount(sound?.[2] ?? ''),
      }
    }
  }
  return container ? { container, duration, video, audio, ...(cover && { cover }) } : null
}
