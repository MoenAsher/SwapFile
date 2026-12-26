import { describe, expect, it } from 'vitest'
import { DEFAULT_IMAGE_SETTINGS } from '../../src/engines/image/types'
import { DEFAULT_VIDEO_SETTINGS } from '../../src/engines/ffmpeg/types'
import {
  batchVideo,
  imageSettings,
  maxEdge,
  parseTime,
  readTrim,
  useSettings,
  videoSettings,
  withFormat,
  withPreset,
  type PictureChoices,
} from '../../src/queue/settings'

const choices = useSettings.getState().pictures
const sized = (patch: Partial<PictureChoices>) => maxEdge({ ...choices, ...patch })

describe('picture settings', () => {
  it('start as the engine defaults', () => {
    expect(imageSettings('JPG', choices)).toEqual(DEFAULT_IMAGE_SETTINGS)
    expect(imageSettings('WebP', choices).format).toBe('webp')
  })

  it('turn the size choice into a longest side', () => {
    expect(sized({ size: '2048' })).toBe(2048)
    expect(sized({ size: 'custom', customEdge: '800' })).toBe(800)
  })

  it.each(['', '0', '-5', '12.5', 'wide'])('keep the original size for "%s"', (customEdge) => {
    expect(sized({ size: 'custom', customEdge })).toBeNull()
  })
})

describe('video settings', () => {
  const video = batchVideo()

  it('start as the engine defaults, with nothing set by the user', () => {
    expect(videoSettings(video)).toEqual(DEFAULT_VIDEO_SETTINGS)
  })

  it('treat GIF as one choice of format and preset', () => {
    expect(withFormat(video, 'GIF').preset).toBe('gif')
    expect(withPreset(video, 'gif').format).toBe('GIF')
    expect(withFormat(withPreset(video, 'gif'), 'MKV')).toMatchObject({
      format: 'MKV',
      preset: 'fast',
    })
    expect(withPreset(withFormat(video, 'GIF'), '720p')).toMatchObject({
      format: 'MP4',
      preset: '720p',
    })
    expect(withFormat(withPreset(video, '720p'), 'MOV').preset).toBe('720p')
    expect(withPreset(withFormat(video, 'MOV'), '720p').format).toBe('MOV')
  })

  it.each([
    ['75', 75],
    ['1:15', 75],
    ['0:01:15.5', 75.5],
    [' 7.5 ', 7.5],
    ['90:00', 5400],
    ['', null],
  ])('read the time "%s"', (text, seconds) => {
    expect(parseTime(text)).toBe(seconds)
  })

  it.each(['abc', '1:5', '1:75', '1:90:00', '-3', '1:', '1:2:3:4'])('refuse "%s"', (text) => {
    expect(parseTime(text)).toBeUndefined()
  })

  it('trim nothing when a time is unreadable or the end is not after the start', () => {
    const trim = (trimStart: string, trimEnd: string) => readTrim({ ...video, trimStart, trimEnd })
    expect(trim('1', '1:00')).toEqual({ start: 1, end: 60 })
    expect(trim('', '5')).toEqual({ start: null, end: 5 })
    for (const [start, end] of [
      ['x', '5'],
      ['1', 'y'],
      ['5', '5'],
    ] as const)
      expect(trim(start, end)).toEqual({ start: null, end: null })
  })
})
