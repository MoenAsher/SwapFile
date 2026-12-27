import type { VideoPreset } from './types'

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
