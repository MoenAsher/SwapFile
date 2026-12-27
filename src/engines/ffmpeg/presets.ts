import type { AudioPreset, VideoPreset } from './types'

export interface Preset {
  id: VideoPreset
  label: string
  hint: string
  /** Length of the output's short side, or null to keep the source's size. */
  shortSide: number | null
  /** H.264/VP9 quality when the picture is made again. Null for GIF, which has none. */
  crf: number | null
  /** kbit/s the preset insists on. Null lets AAC sound be copied. */
  audioBitrate: number | null
}

const BY_ID: Record<VideoPreset, Omit<Preset, 'id'>> = {
  // The CRF only applies when the source or a setting rules out copying.
  fast: {
    label: 'Fast, keep quality',
    hint: 'Copies the picture where it can. Takes seconds.',
    shortSide: null,
    crf: 20,
    audioBitrate: null,
  },
  smaller: {
    label: 'Smaller file',
    hint: 'Saves space with a little less detail. Slower.',
    shortSide: null,
    crf: 26,
    audioBitrate: 128,
  },
  '1080p': {
    label: '1080p',
    hint: 'Full HD. Slower.',
    shortSide: 1080,
    crf: 23,
    audioBitrate: null,
  },
  '720p': {
    label: '720p',
    hint: 'HD, good for sharing. Slower.',
    shortSide: 720,
    crf: 23,
    audioBitrate: null,
  },
  '480p': {
    label: '480p',
    hint: 'Small picture, small file. Slower.',
    shortSide: 480,
    crf: 23,
    audioBitrate: null,
  },
  gif: {
    label: 'GIF',
    hint: 'No sound, 480 pixels wide. Best for short clips.',
    shortSide: null,
    crf: null,
    audioBitrate: null,
  },
}

const ORDER: VideoPreset[] = ['fast', 'smaller', '1080p', '720p', '480p', 'gif']

export const PRESETS: Preset[] = ORDER.map((id) => ({ id, ...BY_ID[id] }))

export const presetFor = (id: VideoPreset): Preset => ({ id, ...BY_ID[id] })

export interface SoundPreset {
  id: AudioPreset
  label: string
  hint: string
  /** kbit/s. */
  audioBitrate: number
  /** Null keeps the source's. */
  channels: 1 | null
}

/** In the order the page lists them. For MP3, M4A and OGG only. */
export const AUDIO_PRESETS: SoundPreset[] = [
  {
    id: 'standard',
    label: 'Standard',
    hint: 'Good for music and the sound of a video.',
    audioBitrate: 192,
    channels: null,
  },
  {
    id: 'high',
    label: 'High quality',
    hint: 'For music you want to keep. Bigger file.',
    audioBitrate: 320,
    channels: null,
  },
  {
    id: 'smaller',
    label: 'Smaller file',
    hint: 'Saves space with a little less detail.',
    audioBitrate: 128,
    channels: null,
  },
  {
    id: 'voice',
    label: 'Voice',
    hint: 'Speech and memos, in mono.',
    audioBitrate: 96,
    channels: 1,
  },
]

export const audioPresetFor = (id: AudioPreset): SoundPreset =>
  AUDIO_PRESETS.find((p) => p.id === id)!
