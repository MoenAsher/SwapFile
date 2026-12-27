import { create } from 'zustand'
import {
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_VIDEO_SETTINGS,
  type AudioFormat,
  type AudioSettings,
  type ConvertSettings,
  type Trim,
  type VideoFormat,
  type VideoPreset,
  type VideoSettings,
} from '../engines/ffmpeg/types'
import {
  DEFAULT_IMAGE_SETTINGS,
  type ImageFormat,
  type ImageSettings,
} from '../engines/image/types'
import { AUDIO_ONLY, TOOLS } from '../features/tools'
import type { ToolId } from './types'

export const SIZES = ['original', '4096', '2048', '1080', 'custom'] as const

/** The picture choices as the controls hold them. */
export type PictureChoices = {
  quality: number
  size: (typeof SIZES)[number]
  /** Typed by hand, so it may be empty or nonsense. */
  customEdge: string
  background: string
  keepMetadata: boolean
}

/** The video choices as the controls hold them: the trim times are typed by hand. */
export type VideoChoices = Pick<
  VideoSettings,
  'preset' | 'shortSide' | 'crf' | 'fps' | 'deinterlace' | 'mute' | 'audioBitrate'
> & {
  format: string
  trimStart: string
  trimEnd: string
  /** Used instead of all the above when the format is "Audio only". */
  audio: AudioChoices
}

/** The audio choices as the controls hold them. Hidden ones are kept, but never converted with. */
export type AudioChoices = Pick<
  AudioSettings,
  'preset' | 'audioBitrate' | 'channels' | 'sampleRate' | 'normalise'
> & { format: string; trimStart: string; trimEnd: string }

const NEW_AUDIO: Omit<AudioChoices, 'format'> = {
  preset: DEFAULT_AUDIO_SETTINGS.preset,
  audioBitrate: DEFAULT_AUDIO_SETTINGS.audioBitrate,
  channels: DEFAULT_AUDIO_SETTINGS.channels,
  sampleRate: DEFAULT_AUDIO_SETTINGS.sampleRate,
  normalise: DEFAULT_AUDIO_SETTINGS.normalise,
  trimStart: '',
  trimEnd: '',
}

interface SettingsState {
  /** Chosen output format per tool; a tool's first output is its default. */
  formats: Partial<Record<ToolId, string>>
  setFormat: (tool: ToolId, format: string) => void
  pictures: PictureChoices
  setPictures: (patch: Partial<PictureChoices>) => void
  /** Everything but the format, which lives in `formats`. */
  video: Omit<VideoChoices, 'format'>
  /** The Audio page's, apart from the format. */
  audio: Omit<AudioChoices, 'format'>
}

export const useSettings = create<SettingsState>()((set) => ({
  formats: {},
  setFormat: (tool, format) => set((s) => ({ formats: { ...s.formats, [tool]: format } })),
  pictures: {
    quality: DEFAULT_IMAGE_SETTINGS.quality,
    size: 'original',
    customEdge: '',
    background: DEFAULT_IMAGE_SETTINGS.background,
    keepMetadata: DEFAULT_IMAGE_SETTINGS.keepMetadata,
  },
  setPictures: (patch) => set((s) => ({ pictures: { ...s.pictures, ...patch } })),
  video: {
    preset: DEFAULT_VIDEO_SETTINGS.preset,
    shortSide: DEFAULT_VIDEO_SETTINGS.shortSide,
    crf: DEFAULT_VIDEO_SETTINGS.crf,
    fps: DEFAULT_VIDEO_SETTINGS.fps,
    deinterlace: DEFAULT_VIDEO_SETTINGS.deinterlace,
    mute: DEFAULT_VIDEO_SETTINGS.mute,
    audioBitrate: DEFAULT_VIDEO_SETTINGS.audioBitrate,
    trimStart: '',
    trimEnd: '',
    audio: { format: TOOLS.audio.outputs[0]!, ...NEW_AUDIO },
  },
  audio: NEW_AUDIO,
}))

export function useFormat(tool: ToolId): string | undefined {
  return useSettings((s) => s.formats[tool]) ?? TOOLS[tool].outputs[0]
}

/** A custom size that isn't a positive whole number keeps the original size. */
export function maxEdge({ size, customEdge }: PictureChoices): number | null {
  if (size === 'original') return null
  const edge = Number(size === 'custom' ? customEdge : size)
  return Number.isInteger(edge) && edge > 0 ? edge : null
}

export function imageSettings(format: string, choices: PictureChoices): ImageSettings {
  return {
    format: format.toLowerCase() as ImageFormat,
    quality: choices.quality,
    maxEdge: maxEdge(choices),
    background: choices.background,
    keepMetadata: choices.keepMetadata,
  }
}

const videoChoicesFrom = ({ formats, video }: SettingsState): VideoChoices => ({
  format: formats.video ?? TOOLS.video.outputs[0]!,
  ...video,
})

export const batchVideo = () => videoChoicesFrom(useSettings.getState())

export function setBatchVideo({ format, ...video }: VideoChoices) {
  useSettings.setState((s) => ({ formats: { ...s.formats, video: format }, video }))
}

const audioChoicesFrom = ({ formats, audio }: SettingsState): AudioChoices => ({
  format: formats.audio ?? TOOLS.audio.outputs[0]!,
  ...audio,
})

export const batchAudio = () => audioChoicesFrom(useSettings.getState())

export function setBatchAudio({ format, ...audio }: AudioChoices) {
  useSettings.setState((s) => ({ formats: { ...s.formats, audio: format }, audio }))
}

/** GIF is one choice whether it is picked as a format or as a preset. */
export function withFormat(choices: VideoChoices, format: string): VideoChoices {
  const gif = format === 'GIF'
  const preset = gif ? 'gif' : choices.preset === 'gif' ? 'fast' : choices.preset
  return { ...choices, format, preset }
}

export function withPreset(choices: VideoChoices, preset: VideoPreset): VideoChoices {
  const gif = preset === 'gif'
  const format = gif ? 'GIF' : choices.format === 'GIF' ? 'MP4' : choices.format
  return { ...choices, preset, format }
}

/** Seconds from "75", "1:15" or "0:01:15.5". Null when empty, undefined when unreadable. */
export function parseTime(text: string): number | null | undefined {
  const typed = text.trim()
  if (!typed) return null
  const match = /^(?:(\d+(?:\.\d+)?)|(?:(\d+):(?=\d\d:))?(\d+):([0-5]\d(?:\.\d+)?))$/.exec(typed)
  if (!match) return undefined
  const [, plain, hours, minutes, seconds] = match
  if (plain !== undefined) return Number(plain)
  if (hours !== undefined && Number(minutes) > 59) return undefined
  return Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds)
}

/** An unreadable time, or an end that isn't after the start, trims nothing. */
export function readTrim({
  trimStart,
  trimEnd,
}: Pick<VideoChoices, 'trimStart' | 'trimEnd'>): Trim {
  const start = parseTime(trimStart)
  const end = parseTime(trimEnd)
  const usable = start !== undefined && end !== undefined && (end === null || end > (start ?? 0))
  return usable ? { start, end } : { start: null, end: null }
}

export function videoSettings(choices: VideoChoices): VideoSettings {
  const { format, preset, shortSide, crf, fps, deinterlace, mute, audioBitrate } = choices
  return {
    kind: 'video',
    format: format.toLowerCase() as VideoFormat,
    preset,
    shortSide,
    crf,
    fps,
    deinterlace,
    mute,
    audioBitrate,
    trim: readTrim(choices),
  }
}

/** A choice the controls hide for this format is left out. */
export function audioSettings(choices: AudioChoices): AudioSettings {
  const { preset, audioBitrate, channels, sampleRate, normalise } = choices
  const format = choices.format.toLowerCase() as AudioFormat
  const lossless = isLossless(choices.format)
  return {
    kind: 'audio',
    format,
    preset: lossless ? DEFAULT_AUDIO_SETTINGS.preset : preset,
    audioBitrate: lossless ? null : audioBitrate,
    channels,
    sampleRate: format === 'ogg' && sampleRate === 44100 ? null : sampleRate,
    normalise,
    trim: readTrim(choices),
  }
}

/** WAV and FLAC keep every sample, so there is no quality to choose. */
export const isLossless = (format: string) => format === 'WAV' || format === 'FLAC'

/** What the Video page converts with: sound alone when that is the chosen format. */
export function videoPageSettings(choices: VideoChoices): ConvertSettings {
  return choices.format === AUDIO_ONLY ? audioSettings(choices.audio) : videoSettings(choices)
}
