import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseFfprobe, parseProbeLog } from '../../src/engines/ffmpeg/probe'
import { createProgress } from '../../src/engines/ffmpeg/progress'
import type { ProbeResult } from '../../src/engines/ffmpeg/types'

const DIR = 'tests/fixtures/probe-logs'
const parse = (name: string) =>
  parseProbeLog(readFileSync(`${DIR}/${name}.log`, 'utf8').split('\n'))

const MOV = 'mov,mp4,m4a,3gp,3g2,mj2'
const picture = (index: number, codec: string, width: number, height: number, fps: number) => ({
  index,
  codec,
  width,
  height,
  fps,
  interlaced: false,
})
const sound = (index: number, codec: string, channels: number) => ({
  index,
  codec,
  sampleRate: 44100,
  channels,
})

const EXPECTED: Record<string, ProbeResult> = {
  'h264-aac': {
    container: MOV,
    duration: 2,
    video: picture(0, 'h264', 640, 360, 30),
    audio: sound(1, 'aac', 1),
  },
  'hevc-aac': {
    container: MOV,
    duration: 2,
    video: picture(0, 'hevc', 640, 360, 30),
    audio: sound(1, 'aac', 1),
  },
  'h264-ac3-interlaced-top': {
    container: 'mpegts',
    duration: 3.01,
    video: { ...picture(0, 'h264', 1920, 1080, 25), interlaced: true },
    audio: sound(1, 'ac3', 1),
  },
  'h264-ac3-interlaced-bottom': {
    container: 'mpegts',
    duration: 1.01,
    video: { ...picture(0, 'h264', 640, 360, 30), interlaced: true },
    audio: sound(1, 'ac3', 6),
  },
  'no-sound': {
    container: MOV,
    duration: 1,
    video: picture(0, 'h264', 640, 360, 29.97),
    audio: null,
  },
  'cover-art': {
    container: 'mp3',
    duration: 1.04,
    video: null,
    audio: sound(0, 'mp3', 2),
    cover: { index: 1, codec: 'mjpeg' },
  },
  // Stored as 640x360 with a quarter turn.
  rotated: {
    container: MOV,
    duration: 2,
    video: picture(0, 'h264', 360, 640, 30),
    audio: sound(1, 'aac', 1),
  },
}

describe('parseProbeLog', () => {
  it('has an expectation for every saved log', () => {
    const logs = readdirSync(DIR).filter((f) => f.endsWith('.log'))
    expect(logs.map((f) => f.slice(0, -4)).sort()).toEqual(Object.keys(EXPECTED).sort())
  })

  it.each(Object.entries(EXPECTED))('reads %s', (name, expected) => {
    expect(parse(name)).toEqual(expected)
  })

  it('reads a rotation the way the browser core writes it', () => {
    const log = readFileSync(`${DIR}/rotated.log`, 'utf8')
    const lines = log.replace('displaymatrix:', 'Display Matrix:').split('\n')
    expect(parseProbeLog(lines)).toEqual(EXPECTED.rotated)
  })

  it('is null when ffmpeg could not open the file', () => {
    expect(parseProbeLog(['input: Invalid data found when processing input'])).toBeNull()
  })

  it('ignores lines from threads between the others', () => {
    const lines = readFileSync(`${DIR}/h264-aac.log`, 'utf8').split('\n')
    const mixed = lines.flatMap((line) => [line, '[h264 @ 0x1] concealing 3 DC errors'])
    expect(parseProbeLog(mixed)).toEqual(EXPECTED['h264-aac'])
  })

  it('leaves an unknown duration null', () => {
    const lines = ["Input #0, h264, from '/in/input':", '  Duration: N/A, bitrate: N/A']
    expect(parseProbeLog(lines)?.duration).toBeNull()
  })
})

describe('parseFfprobe', () => {
  const stream = {
    index: 1,
    codec_type: 'video',
    codec_name: 'h264',
    width: 1920,
    height: 1080,
    avg_frame_rate: '30000/1001',
    field_order: 'bb',
  }
  const json = (streams: unknown[]) =>
    JSON.stringify({ streams, format: { format_name: MOV, duration: '2.004000' } })

  it('skips cover art and rounds like the log', () => {
    const cover = { ...stream, index: 0, codec_name: 'mjpeg', disposition: { attached_pic: 1 } }
    const audio = { index: 2, codec_type: 'audio', codec_name: 'aac', sample_rate: '48000' }
    expect(parseFfprobe(json([cover, stream, audio]))).toEqual({
      container: MOV,
      duration: 2,
      video: {
        index: 1,
        codec: 'h264',
        width: 1920,
        height: 1080,
        fps: 29.97,
        interlaced: true,
      },
      audio: { index: 2, codec: 'aac', sampleRate: 48000, channels: null },
      cover: { index: 0, codec: 'mjpeg' },
    })
  })

  it.each([
    [90, 1080, 1920],
    [-90, 1080, 1920],
    [270, 1080, 1920],
    [180, 1920, 1080],
    [0, 1920, 1080],
  ])('applies a turn of %s degrees to the size', (rotation, width, height) => {
    const turned = { ...stream, side_data_list: [{ side_data_type: 'Display Matrix', rotation }] }
    expect(parseFfprobe(json([turned]))?.video).toMatchObject({ width, height })
  })

  it.each([
    ['not JSON', '{'],
    ['nothing', '{}'],
    ['a video with no size', json([{ ...stream, width: 0 }])],
  ])('rejects %s', (_name, text) => {
    expect(parseFfprobe(text)).toBeNull()
  })
})

describe('createProgress', () => {
  const collect = (duration: number | null) => {
    const seen: number[] = []
    return { seen, progress: createProgress(duration, (p) => seen.push(p)) }
  }

  it('only goes forwards, and stops at 99', () => {
    const { seen, progress } = collect(10)
    for (const time of [1e6, 5e6, 3e6, -9e15, 9e15, 10e6, 11e6]) progress.time(time)
    expect(seen).toEqual([10, 50, 99])
  })

  it('reads time= from the log until an event gives a time', () => {
    const { seen, progress } = collect(100)
    progress.time(-1)
    progress.line('frame=  1 time=00:00:20.00 bitrate=N/A')
    progress.time(30e6)
    progress.line('time=00:00:90.00')
    expect(seen).toEqual([20, 30])
  })

  it('reports nothing without a duration', () => {
    const { seen, progress } = collect(null)
    progress.time(1e6)
    expect(seen).toEqual([])
  })
})
