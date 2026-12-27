import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_VIDEO_SETTINGS,
  type AudioSettings,
  type ProbeResult,
  type VideoSettings,
} from '../../src/engines/ffmpeg/types'
import {
  checkMemory,
  expectedOutputBytes,
  tooLargeMessage,
  type MemoryCheck,
} from '../../src/lib/memory'

const check = (changes: Partial<MemoryCheck>) =>
  checkMemory({ inputBytes: 0, outputBytes: 0, mounted: true, mobile: true, ...changes })

describe('checkMemory', () => {
  it('counts the input once when mounted, twice when copied, plus the output', () => {
    expect(check({ inputBytes: 5e8, outputBytes: 1e8 }).needBytes).toBe(6e8)
    expect(check({ inputBytes: 5e8, outputBytes: 1e8, mounted: false }).needBytes).toBe(11e8)
  })

  it('allows 1.2 GB on phones and 2 GB on desktop, inclusive', () => {
    expect(check({ inputBytes: 1.2e9 })).toMatchObject({ limitBytes: 1.2e9, tooLarge: false })
    expect(check({ inputBytes: 1.2e9 + 1 }).tooLarge).toBe(true)
    expect(check({ inputBytes: 2e9, mobile: false })).toMatchObject({
      limitBytes: 2e9,
      tooLarge: false,
    })
  })

  it('uses half the device memory only when that is lower', () => {
    expect(check({ deviceMemoryGB: 2 }).limitBytes).toBe(1e9)
    expect(check({ deviceMemoryGB: 8 }).limitBytes).toBe(1.2e9)
    expect(check({ deviceMemoryGB: 0.5, mobile: false }).limitBytes).toBe(2.5e8)
  })
})

describe('tooLargeMessage', () => {
  it('names the size and suggests Fast on a phone', () => {
    expect(tooLargeMessage(2.8e9, { mobile: true, fast: false, kind: 'video' })).toBe(
      "This 2.8 GB clip may be too large for your phone's browser. Try 'Fast, keep quality', or convert on a computer.",
    )
  })

  const start = 'This 2.8 GB clip may be too large for'

  it.each([
    [true, true, `${start} your phone's browser. Convert on a computer.`],
    [false, false, `${start} this browser. Try 'Fast, keep quality'.`],
    [false, true, `${start} this browser.`],
  ])('mobile %s, fast %s', (mobile, fast, text) => {
    expect(tooLargeMessage(2.8e9, { mobile, fast, kind: 'video' })).toBe(text)
  })
})

it('calls a sound a file, not a clip', () => {
  expect(tooLargeMessage(2.8e9, { mobile: false, fast: true, kind: 'audio' })).toBe(
    'This 2.8 GB file may be too large for this browser.',
  )
})

describe('expectedOutputBytes', () => {
  const probe: ProbeResult = {
    container: 'mpegts',
    duration: 100,
    video: { index: 0, codec: 'h264', width: 1920, height: 1080, fps: 25, interlaced: true },
    audio: { index: 1, codec: 'ac3', sampleRate: 48000, channels: 2 },
  }
  const video = (changes: Partial<VideoSettings> = {}): VideoSettings => ({
    ...DEFAULT_VIDEO_SETTINGS,
    ...changes,
  })
  const audio = (format: AudioSettings['format']): AudioSettings => ({
    ...DEFAULT_AUDIO_SETTINGS,
    format,
  })

  it('is about the input for a copy, scaled by the trim', () => {
    expect(expectedOutputBytes(1e9, probe, video())).toBe(1e9)
    expect(expectedOutputBytes(1e9, probe, video({ trim: { start: 25, end: 75 } }))).toBe(5e8)
  })

  it('shrinks for smaller pictures', () => {
    expect(expectedOutputBytes(1e9, probe, video({ preset: '720p' }))).toBeLessThan(5e8)
    expect(expectedOutputBytes(1e9, probe, video({ preset: 'smaller' }))).toBe(6e8)
    const upright = { ...probe, video: { ...probe.video!, width: 1080, height: 1920 } }
    const smaller = video({ preset: '720p' })
    expect(expectedOutputBytes(1e9, upright, smaller)).toBe(
      expectedOutputBytes(1e9, probe, smaller),
    )
  })

  it('works from the bitrate for sound', () => {
    expect(expectedOutputBytes(1e9, probe, audio('mp3'))).toBe(2.4e6)
    expect(expectedOutputBytes(1e9, probe, audio('wav'))).toBe(19.2e6)
  })

  it('takes the size of sound from the preset and the options', () => {
    const size = (format: AudioSettings['format'], changes: Partial<AudioSettings>) =>
      expectedOutputBytes(1e9, probe, { ...audio(format), ...changes })
    expect(size('mp3', { preset: 'high' })).toBe(4e6)
    expect(size('mp3', { preset: 'voice' })).toBe(1.2e6)
    expect(size('mp3', { preset: 'voice', audioBitrate: 128 })).toBe(1.6e6)
    expect(size('wav', { preset: 'voice' })).toBe(19.2e6)
    expect(size('wav', { channels: 1, sampleRate: 44100 })).toBe(8.82e6)
    expect(size('flac', { channels: 1 })).toBe(4.8e6)
  })

  it('never exceeds twice the input, except for sound', () => {
    expect(expectedOutputBytes(1000, probe, audio('wav'))).toBeGreaterThan(2000)
    expect(expectedOutputBytes(1000, probe, video({ format: 'gif' }))).toBe(2000)
  })
})
