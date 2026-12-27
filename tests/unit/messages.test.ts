import { describe, expect, it } from 'vitest'
import { notAudioMessage, notVideoMessage, runToast } from '../../src/lib/messages'

describe('notVideoMessage', () => {
  it('names the file only when others were picked with it', () => {
    const advice = 'Try the Pictures or Audio tool.'
    expect(notVideoMessage(['a.jpg'], true)).toBe(`This isn't a video file. ${advice}`)
    expect(notVideoMessage(['a.jpg'], false)).toBe(`a.jpg isn't a video file. ${advice}`)
    expect(notVideoMessage(['a.jpg', 'b.mp3'], false)).toBe(`2 files aren't video files. ${advice}`)
  })
})

describe('notAudioMessage', () => {
  it('names the file only when others were picked with it', () => {
    const advice = 'Try the Pictures or PDF tool.'
    expect(notAudioMessage(['a.jpg'], true)).toBe(`This isn't an audio or video file. ${advice}`)
    expect(notAudioMessage(['a.jpg'], false)).toBe(`a.jpg isn't an audio or video file. ${advice}`)
    expect(notAudioMessage(['a.jpg', 'b.pdf'], false)).toBe(
      `2 files aren't audio or video files. ${advice}`,
    )
  })
})

describe('runToast', () => {
  it('says how many files are ready', () => {
    expect(runToast({ done: 6, failed: 0, cancelled: 0 })).toEqual({
      tone: 'info',
      title: 'Conversion complete',
      body: '6 files ready.',
    })
  })

  it('counts the failures', () => {
    expect(runToast({ done: 1, failed: 2, cancelled: 0 })).toMatchObject({
      tone: 'error',
      body: "2 files couldn't be converted. 1 file ready.",
    })
    expect(runToast({ done: 0, failed: 1, cancelled: 0 })).toMatchObject({
      title: 'Conversion failed',
      body: "1 file couldn't be converted.",
    })
  })

  it('stays quiet when nothing finished', () => {
    expect(runToast({ done: 0, failed: 0, cancelled: 3 })).toBeNull()
  })
})
