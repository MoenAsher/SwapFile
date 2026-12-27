import { describe, expect, it } from 'vitest'
import { DEFAULT_AUDIO_SETTINGS } from '../../src/engines/ffmpeg/types'
import { formatLength } from '../../src/features/audio/length'
import { AUDIO_ONLY } from '../../src/features/tools'
import {
  audioSettings,
  batchAudio,
  batchVideo,
  videoPageSettings,
  withFormat,
  withPreset,
  type AudioChoices,
} from '../../src/queue/settings'

const DEFAULTS = batchAudio()
const chosen: AudioChoices = {
  ...DEFAULTS,
  preset: 'voice',
  audioBitrate: 128,
  channels: 2,
  sampleRate: 44100,
  normalise: true,
  trimStart: '1',
  trimEnd: '0:02',
}

describe('audio settings', () => {
  it('start as the engine defaults', () => {
    expect(audioSettings(DEFAULTS)).toEqual(DEFAULT_AUDIO_SETTINGS)
  })

  it('carry every choice the controls show', () => {
    expect(audioSettings({ ...chosen, format: 'M4A' })).toEqual({
      kind: 'audio',
      format: 'm4a',
      preset: 'voice',
      audioBitrate: 128,
      channels: 2,
      sampleRate: 44100,
      normalise: true,
      trim: { start: 1, end: 2 },
    })
  })

  it.each(['WAV', 'FLAC'])('leave the preset and bitrate out of %s', (format) => {
    expect(audioSettings({ ...chosen, format })).toMatchObject({
      preset: 'standard',
      audioBitrate: null,
      channels: 2,
      sampleRate: 44100,
      normalise: true,
    })
  })

  it('leave 44.1 kHz out of OGG, and keep 48 kHz', () => {
    expect(audioSettings({ ...chosen, format: 'OGG' }).sampleRate).toBeNull()
    const at48 = { ...chosen, format: 'OGG', sampleRate: 48000 as const }
    expect(audioSettings(at48).sampleRate).toBe(48000)
  })
})

describe('"Audio only" on the Video page', () => {
  const video = batchVideo()

  it('converts with the audio settings kept there', () => {
    const choices = withFormat({ ...video, mute: true, audio: chosen }, AUDIO_ONLY)
    expect(videoPageSettings(choices)).toEqual(audioSettings(chosen))
    expect(videoPageSettings(video).kind).toBe('video')
  })

  it('drops the GIF preset', () => {
    expect(withFormat(withPreset(video, 'gif'), AUDIO_ONLY).preset).toBe('fast')
  })
})

describe('formatLength', () => {
  it.each([
    [3, '0:03'],
    [187.4, '3:07'],
    [3599.6, '1:00:00'],
    [3765, '1:02:45'],
  ])('writes %s seconds as %s', (seconds, text) => {
    expect(formatLength(seconds)).toBe(text)
  })
})
