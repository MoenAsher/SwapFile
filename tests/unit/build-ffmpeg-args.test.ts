import { describe, expect, it } from 'vitest'
import {
  buildFfmpegArgs,
  outputDuration,
  videoPathFor,
} from '../../src/engines/ffmpeg/buildFfmpegArgs'
import {
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_VIDEO_SETTINGS,
  type AudioFormat,
  type AudioSettings,
  type AudioStream,
  type ProbeResult,
  type VideoSettings,
} from '../../src/engines/ffmpeg/types'
import { ConversionError } from '../../src/lib/errors'

const mts: ProbeResult = {
  container: 'mpegts',
  duration: 3,
  video: { index: 0, codec: 'h264', width: 1920, height: 1080, fps: 25, interlaced: true },
  audio: { index: 1, codec: 'ac3', sampleRate: 48000, channels: 2 },
}
const phone: ProbeResult = {
  container: 'mov,mp4,m4a,3gp,3g2,mj2',
  duration: 2,
  video: { ...mts.video!, width: 640, height: 360, fps: 30, interlaced: false },
  audio: { ...mts.audio!, codec: 'aac' },
}
const withVideo = (codec: string): ProbeResult => ({ ...phone, video: { ...phone.video!, codec } })

const video = (changes: Partial<VideoSettings> = {}): VideoSettings => ({
  ...DEFAULT_VIDEO_SETTINGS,
  ...changes,
})
const sound = (format: AudioFormat, changes: Partial<AudioSettings> = {}): AudioSettings => ({
  ...DEFAULT_AUDIO_SETTINGS,
  format,
  ...changes,
})

const HEAD = ['-hide_banner', '-nostdin', '-y']
const IN = [...HEAD, '-i', '/in/input']
const MAPS = ['-map', '0:0', '-map', '0:1']
const AAC192 = ['-c:a', 'aac', '-b:a', '192k']
const FASTSTART = ['-movflags', '+faststart']
const META = [
  ...['-map_metadata', '0'],
  ...['-metadata', 'location=', '-metadata:s', 'location='],
  ...['-metadata', 'location-eng=', '-metadata:s', 'location-eng='],
  ...['-metadata', 'com.apple.quicktime.location.ISO6709='],
  ...['-metadata:s', 'com.apple.quicktime.location.ISO6709='],
  ...['-metadata', 'com.apple.quicktime.location.accuracy.horizontal='],
  ...['-metadata:s', 'com.apple.quicktime.location.accuracy.horizontal='],
]
const x264 = (crf: number) => [
  ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf)],
  ...['-pix_fmt', 'yuv420p'],
]
const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1]

describe('fast path', () => {
  it.each(['mp4', 'mov'] as const)('copies MTS H.264 into %s and converts AC-3', (format) => {
    expect(buildFfmpegArgs(mts, video({ format }))).toEqual([
      ...IN,
      ...MAPS,
      ...['-c:v', 'copy'],
      ...AAC192,
      ...FASTSTART,
      ...META,
      `/out/output.${format}`,
    ])
    expect(videoPathFor(mts, video({ format }))).toBe('copy')
  })

  it('copies MP4 H.264+AAC into MOV in full', () => {
    expect(buildFfmpegArgs(phone, video({ format: 'mov' }))).toEqual([
      ...IN,
      ...MAPS,
      ...['-c:v', 'copy', '-c:a', 'copy'],
      ...FASTSTART,
      ...META,
      '/out/output.mov',
    ])
  })

  it('tags copied HEVC as hvc1', () => {
    expect(buildFfmpegArgs(withVideo('hevc'), video())).toEqual([
      ...IN,
      ...MAPS,
      ...['-c:v', 'copy', '-tag:v', 'hvc1', '-c:a', 'copy'],
      ...FASTSTART,
      ...META,
      '/out/output.mp4',
    ])
    expect(buildFfmpegArgs(withVideo('hevc'), video({ format: 'mkv' }))).not.toContain('hvc1')
  })

  it('maps by the probed index', () => {
    const probe = { ...mts, video: { ...mts.video!, index: 2 }, audio: { ...mts.audio!, index: 4 } }
    expect(buildFfmpegArgs(probe, video()).join(' ')).toContain('-map 0:2 -map 0:4')
  })

  it('mute drops the sound and still copies the picture', () => {
    expect(buildFfmpegArgs(mts, video({ mute: true }))).toEqual([
      ...IN,
      ...['-map', '0:0', '-c:v', 'copy', '-an'],
      ...FASTSTART,
      ...META,
      '/out/output.mp4',
    ])
  })

  it('re-encodes AAC when a bitrate is set, picture untouched', () => {
    const args = buildFfmpegArgs(phone, video({ audioBitrate: 96 }))
    expect(args.join(' ')).toContain('-c:v copy -c:a aac -b:a 96k')
  })

  it('keeps the fast path when trimming', () => {
    expect(buildFfmpegArgs(mts, video({ trim: { start: 0.5, end: 2 } }))).toEqual([
      ...HEAD,
      ...['-ss', '0.5', '-to', '2', '-i', '/in/input'],
      ...MAPS,
      ...['-c:v', 'copy'],
      ...AAC192,
      ...FASTSTART,
      ...META,
      '/out/output.mp4',
    ])
  })

  it.each(['vp9', 'mpeg2video'])('re-encodes %s at CRF 20 for MP4', (codec) => {
    expect(videoPathFor(withVideo(codec), video())).toBe('encode')
    expect(buildFfmpegArgs(withVideo(codec), video())).toEqual([
      ...IN,
      ...MAPS,
      ...x264(20),
      ...['-c:a', 'copy'],
      ...FASTSTART,
      ...META,
      '/out/output.mp4',
    ])
  })

  it('copies anything into MKV', () => {
    const probe = { ...withVideo('vp9'), audio: { ...mts.audio!, codec: 'opus' } }
    expect(buildFfmpegArgs(probe, video({ format: 'mkv' }))).toEqual([
      ...IN,
      ...MAPS,
      ...['-c:v', 'copy', '-c:a', 'copy'],
      ...META,
      '/out/output.mkv',
    ])
  })
})

describe('re-encode', () => {
  it('deinterlace forces yadif', () => {
    expect(videoPathFor(mts, video({ deinterlace: true }))).toBe('encode')
    expect(buildFfmpegArgs(mts, video({ deinterlace: true }))).toEqual([
      ...IN,
      ...MAPS,
      ...['-vf', 'yadif'],
      ...x264(20),
      ...AAC192,
      ...FASTSTART,
      ...META,
      '/out/output.mp4',
    ])
  })

  it('720p scales to -2:720', () => {
    expect(buildFfmpegArgs(mts, video({ preset: '720p' }))).toEqual([
      ...IN,
      ...MAPS,
      ...['-vf', 'scale=-2:720'],
      ...x264(23),
      ...AAC192,
      ...FASTSTART,
      ...META,
      '/out/output.mp4',
    ])
  })

  it('sets the short side, whichever way up the clip is', () => {
    const scale = (width: number, height: number, changes: Partial<VideoSettings>) =>
      after(
        buildFfmpegArgs({ ...mts, video: { ...mts.video!, width, height } }, video(changes)),
        '-vf',
      )
    expect(scale(1080, 1920, { preset: '720p' })).toBe('scale=720:-2')
    expect(scale(1080, 1920, { shortSide: 480 })).toBe('scale=480:-2')
    expect(scale(1080, 1080, { preset: '720p' })).toBe('scale=-2:720')
    expect(scale(1440, 1080, { preset: '720p' })).toBe('scale=-2:720')
    const upright = { ...mts, video: { ...mts.video!, width: 720, height: 1280 } }
    expect(buildFfmpegArgs(upright, video({ preset: '720p' }))).not.toContain('-vf')
    expect(buildFfmpegArgs(upright, video({ format: 'gif', shortSide: 480 })).join(' ')).toContain(
      'scale=480:-2:flags=lanczos',
    )
  })

  it('smaller uses CRF 26 and AAC 128k, even from AAC', () => {
    expect(buildFfmpegArgs(phone, video({ preset: 'smaller' }))).toEqual([
      ...IN,
      ...MAPS,
      ...x264(26),
      ...['-c:a', 'aac', '-b:a', '128k'],
      ...FASTSTART,
      ...META,
      '/out/output.mp4',
    ])
  })

  it('copies AAC for the size presets and re-encodes HEVC to H.264', () => {
    const args = buildFfmpegArgs(withVideo('hevc'), video({ preset: '1080p' }))
    expect(args).toContain('libx264')
    expect(after(args, '-c:a')).toBe('copy')
  })

  it('never enlarges', () => {
    for (const preset of ['1080p', '720p', '480p'] as const) {
      expect(buildFfmpegArgs(phone, video({ preset }))).not.toContain('-vf')
    }
    expect(buildFfmpegArgs(mts, video({ preset: '1080p' }))).not.toContain('-vf')
  })

  it('takes the CRF from the setting', () => {
    expect(buildFfmpegArgs(mts, video({ crf: 30 }))).toEqual([
      ...IN,
      ...MAPS,
      ...x264(30),
      ...AAC192,
      ...FASTSTART,
      ...META,
      '/out/output.mp4',
    ])
    expect(after(buildFfmpegArgs(mts, video({ preset: 'smaller', crf: 18 })), '-crf')).toBe('18')
  })

  it('applies the frame rate', () => {
    expect(buildFfmpegArgs(mts, video({ fps: 30 }))).toEqual([
      ...IN,
      ...MAPS,
      ...['-vf', 'fps=30'],
      ...x264(20),
      ...AAC192,
      ...FASTSTART,
      ...META,
      '/out/output.mp4',
    ])
  })

  it('orders yadif, scale, fps and lets the resolution override the preset', () => {
    const args = buildFfmpegArgs(
      mts,
      video({ preset: '720p', shortSide: 480, deinterlace: true, fps: 25 }),
    )
    expect(after(args, '-vf')).toBe('yadif,scale=-2:480,fps=25')
  })

  it('evens out odd sides for H.264', () => {
    const odd = { ...phone, video: { ...phone.video!, width: 641 } }
    expect(after(buildFfmpegArgs(odd, video({ crf: 23 })), '-vf')).toBe(
      'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    )
  })

  it('makes WebM with realtime VP9 and Opus', () => {
    expect(videoPathFor(phone, video({ format: 'webm' }))).toBe('encode')
    expect(buildFfmpegArgs(phone, video({ format: 'webm' }))).toEqual([
      ...IN,
      ...MAPS,
      ...['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1'],
      ...['-crf', '20', '-b:v', '0', '-pix_fmt', 'yuv420p'],
      ...['-c:a', 'libopus', '-b:a', '192k'],
      ...META,
      '/out/output.webm',
    ])
  })

  it('downmixes surround sound for Opus', () => {
    const surround = { ...mts, audio: { ...mts.audio!, channels: 6 } }
    expect(after(buildFfmpegArgs(surround, video({ format: 'webm' })), '-ac')).toBe('2')
    expect(after(buildFfmpegArgs(surround, sound('ogg')), '-ac')).toBe('2')
  })

  it('writes no audio options for a silent source', () => {
    const silent = { ...mts, audio: null }
    for (const settings of [video(), video({ mute: true }), video({ preset: 'smaller' })]) {
      const args = buildFfmpegArgs(silent, settings)
      expect(args.filter((a) => a === '-map')).toHaveLength(1)
      for (const flag of ['-c:a', '-b:a', '-an']) expect(args).not.toContain(flag)
    }
  })
})

describe('GIF', () => {
  const palette = 'split[a][b];[a]palettegen[p];[b][p]paletteuse[v]'
  const expected = [
    ...IN,
    '-filter_complex',
    `[0:0]fps=12,scale='min(480,iw)':-1:flags=lanczos,${palette}`,
    ...['-map', '[v]', ...META, '/out/output.gif'],
  ]

  it('uses a palette in one command, from either the format or the preset', () => {
    expect(buildFfmpegArgs(mts, video({ format: 'gif' }))).toEqual(expected)
    expect(buildFfmpegArgs(mts, video({ preset: 'gif' }))).toEqual(expected)
    expect(videoPathFor(mts, video({ format: 'gif' }))).toBe('encode')
  })

  it('respects trim and deinterlace', () => {
    const args = buildFfmpegArgs(
      mts,
      video({ format: 'gif', deinterlace: true, trim: { start: 1, end: null } }),
    )
    expect(args.slice(3, 7)).toEqual(['-i', '/in/input', '-ss', '1'])
    expect(after(args, '-filter_complex')).toMatch(/^\[0:0\]yadif,fps=12,/)
  })
})

describe('sound only', () => {
  it.each<[AudioFormat, string[]]>([
    ['mp3', ['-c:a', 'libmp3lame', '-b:a', '192k']],
    ['m4a', AAC192],
    ['wav', ['-c:a', 'pcm_s16le']],
    ['flac', ['-c:a', 'flac']],
    ['ogg', ['-c:a', 'libopus', '-b:a', '192k']],
  ])('extracts %s from MTS with AC-3', (format, codec) => {
    expect(buildFfmpegArgs(mts, sound(format))).toEqual([
      ...IN,
      ...['-map', '0:1', '-vn'],
      ...codec,
      ...(format === 'm4a' ? FASTSTART : []),
      ...META,
      `/out/output.${format}`,
    ])
  })

  const LOSSY = ['mp3', 'm4a', 'ogg'] as const
  const LOSSLESS = ['wav', 'flac'] as const
  const ALL = [...LOSSY, ...LOSSLESS]
  const from = (changes: Partial<AudioStream>, probe: ProbeResult = mts): ProbeResult => ({
    ...probe,
    audio: { ...probe.audio!, ...changes },
  })
  /** The options for the sound, without what every output has. */
  const options = (probe: ProbeResult, settings: AudioSettings) => {
    const args = buildFfmpegArgs(probe, settings)
    return args.slice(args.indexOf('-c:a'), args.indexOf('-map_metadata')).join(' ')
  }

  describe.each(LOSSY)('%s options', (format) => {
    it.each([
      ['standard', 192, false],
      ['high', 320, false],
      ['smaller', 128, false],
      ['voice', 96, true],
    ] as const)('preset %s', (preset, kbps, mono) => {
      const args = options(mts, sound(format, { preset }))
      expect(args).toContain(`-b:a ${kbps}k`)
      expect(args.includes('-ac 1')).toBe(mono)
    })

    it.each([96, 128, 192, 256, 320] as const)('bitrate %s wins over the preset', (rate) => {
      const args = options(mts, sound(format, { preset: 'voice', audioBitrate: rate }))
      // Opus takes 256 at most for one channel.
      expect(args).toContain(`-b:a ${format === 'ogg' ? Math.min(rate, 256) : rate}k`)
    })
  })

  it.each(ALL)('sets the channels of %s, over the preset', (format) => {
    for (const channels of [1, 2] as const) {
      const args = options(mts, sound(format, { channels, preset: 'voice' }))
      expect(args).toContain(`-ac ${channels}`)
      expect(args.match(/-ac /g)).toHaveLength(1)
    }
  })

  it.each(LOSSLESS)('ignores the preset and the bitrate for %s', (format) => {
    const plain = buildFfmpegArgs(mts, sound(format))
    for (const preset of ['high', 'smaller', 'voice'] as const) {
      expect(buildFfmpegArgs(mts, sound(format, { preset, audioBitrate: 96 }))).toEqual(plain)
    }
  })

  it.each(['mp3', 'm4a', 'wav', 'flac'] as const)('sets the sample rate of %s', (format) => {
    for (const sampleRate of [44100, 48000] as const) {
      expect(options(mts, sound(format, { sampleRate }))).toContain(`-ar ${sampleRate}`)
    }
  })

  it('ignores 44.1 kHz for OGG', () => {
    expect(options(mts, sound('ogg', { sampleRate: 44100 }))).not.toContain('-ar')
    expect(options(mts, sound('ogg', { sampleRate: 48000 }))).toContain('-ar 48000')
  })

  it.each(ALL)('follows loudnorm to %s with a sample rate', (format) => {
    const after = (audio: Partial<AudioStream>, changes: Partial<AudioSettings> = {}) =>
      /-af loudnorm -ar (\d+)/.exec(
        options(from(audio), sound(format, { normalise: true, ...changes })),
      )?.[1]
    const opus = format === 'ogg'
    expect(after({ sampleRate: 44100 })).toBe(opus ? '48000' : '44100')
    expect(after({ sampleRate: 48000 })).toBe('48000')
    expect(after({ sampleRate: null })).toBe('48000')
    expect(after({ sampleRate: 48000 }, { sampleRate: 44100 })).toBe(opus ? '48000' : '44100')
    expect(after({ sampleRate: 44100 }, { sampleRate: 48000 })).toBe('48000')
    const holds96 = format === 'm4a' || format === 'wav' || format === 'flac'
    expect(after({ sampleRate: 96000 })).toBe(holds96 ? '96000' : '48000')
  })

  it('gives FLAC fixed blocks after loudnorm', () => {
    expect(options(mts, sound('flac', { normalise: true }))).toContain('-frame_size 4096')
    expect(options(mts, sound('flac'))).not.toContain('-frame_size')
  })

  it('keeps the Opus limits', () => {
    const ogg = (channels: number | null, changes: Partial<AudioSettings> = {}) =>
      options(from({ channels }), sound('ogg', { audioBitrate: 320, ...changes }))
    expect(ogg(1)).toBe('-c:a libopus -b:a 256k')
    expect(ogg(2)).toBe('-c:a libopus -b:a 320k')
    expect(ogg(6)).toBe('-c:a libopus -b:a 320k -ac 2')
    expect(ogg(null)).toBe('-c:a libopus -b:a 320k -ac 2')
    expect(ogg(6, { channels: 1 })).toBe('-c:a libopus -b:a 256k -ac 1')
    expect(ogg(1, { channels: 2 })).toBe('-c:a libopus -b:a 320k -ac 2')
  })

  it('copies AAC into M4A only when nothing asks for a change', () => {
    expect(options(phone, sound('m4a'))).toBe('-c:a copy -movflags +faststart')
    expect(options(phone, sound('m4a', { trim: { start: 0.5, end: 1 } }))).toBe(
      '-c:a copy -movflags +faststart',
    )
    const changes: Partial<AudioSettings>[] = [
      { preset: 'high' },
      { preset: 'smaller' },
      { preset: 'voice' },
      { audioBitrate: 192 },
      { channels: 2 },
      { sampleRate: 48000 },
      { normalise: true },
    ]
    for (const change of changes) {
      expect(options(phone, sound('m4a', change))).toContain('-c:a aac')
    }
    expect(options(mts, sound('m4a'))).toContain('-c:a aac')
  })

  it('trims before the input', () => {
    const args = buildFfmpegArgs(mts, sound('flac', { trim: { start: 1, end: 2 } }))
    expect(args.slice(3, 9)).toEqual(['-ss', '1', '-to', '2', '-i', '/in/input'])
  })

  const song: ProbeResult = {
    container: 'mp3',
    duration: 3,
    video: null,
    audio: { index: 0, codec: 'mp3', sampleRate: 44100, channels: 2 },
    cover: { index: 1, codec: 'mjpeg' },
  }
  const COVER = ['-map', '0:1', '-c:v', 'copy', '-disposition:v:0', 'attached_pic']

  it.each(['mp3', 'm4a'] as const)('keeps the cover in %s, trimmed or not', (format) => {
    for (const trim of [undefined, { start: 1, end: 2 }]) {
      const args = buildFfmpegArgs(song, sound(format, trim && { trim }))
      expect(args.join(' ')).toContain(`-map 0:0 ${COVER.join(' ')} -c:a`)
      expect(args).not.toContain('-vn')
    }
  })

  it.each(['wav', 'flac', 'ogg'] as const)('drops the cover for %s', (format) => {
    const args = buildFfmpegArgs(song, sound(format))
    expect(args).toContain('-vn')
    expect(args).not.toContain('0:1')
  })

  it('drops a cover the target cannot hold', () => {
    const gif = { ...song, cover: { index: 1, codec: 'gif' } }
    expect(buildFfmpegArgs(gif, sound('m4a'))).toContain('-vn')
    expect(buildFfmpegArgs(gif, sound('mp3'))).not.toContain('-vn')
  })

  it.each(ALL)('reads Ogg tags off the stream for %s', (format) => {
    const ogg = { ...song, container: 'ogg', cover: undefined }
    const args = buildFfmpegArgs(ogg, sound(format))
    expect(after(args, '-map_metadata')).toBe('0:s:0')
    expect(args).toContain('location=')
    expect(after(buildFfmpegArgs(song, sound(format)), '-map_metadata')).toBe('0')
  })

  it('refuses a file without the stream asked for', () => {
    expect(() => buildFfmpegArgs({ ...mts, audio: null }, sound('mp3'))).toThrow(ConversionError)
    expect(() => buildFfmpegArgs({ ...mts, video: null }, video())).toThrow(ConversionError)
  })
})

describe('location', () => {
  it.each([
    video(),
    video({ crf: 23 }),
    video({ format: 'mov' }),
    video({ format: 'mkv' }),
    video({ format: 'webm' }),
    video({ format: 'gif' }),
    ...(['mp3', 'm4a', 'wav', 'flac', 'ogg'] as const).map((format) => sound(format)),
  ])('is cleared and the date kept in every output: %o', (settings) => {
    const args = buildFfmpegArgs(phone, settings)
    expect(args.slice(-META.length - 1, -1)).toEqual(META)
  })
})

describe('trim', () => {
  it('seeks early before a re-encode and cuts exactly after -i', () => {
    const long = { ...mts, duration: 60 }
    const trim = { start: 10.2, end: 20 }
    expect(buildFfmpegArgs(long, video({ deinterlace: true, trim })).slice(3, 11)).toEqual([
      ...['-ss', '7.2', '-to', '20', '-i', '/in/input'],
      ...['-ss', '3'],
    ])
    expect(buildFfmpegArgs(long, sound('mp3', { trim })).slice(3, 9)).toEqual([
      ...['-ss', '10.2', '-to', '20', '-i', '/in/input'],
    ])
  })

  const cases: [number | null, number | null, string[], number][] = [
    [2, 1, [], 3],
    [5, null, [], 3],
    [-1, -2, [], 3],
    [NaN, Infinity, [], 3],
    [null, 0, [], 3],
    [5, 2, ['-to', '2'], 2],
    [1, 10, ['-ss', '1', '-to', '10'], 2],
  ]

  it.each(cases)('start %s, end %s', (start, end, flags, length) => {
    const settings = video({ trim: { start, end } })
    const args = buildFfmpegArgs(mts, settings)
    expect(args.slice(3, args.indexOf('-i'))).toEqual(flags)
    expect(outputDuration(mts, settings)).toBe(length)
  })

  it('has no length when the file does not say and no end is set', () => {
    const unknown = { ...mts, duration: null }
    expect(outputDuration(unknown, video())).toBeNull()
    expect(outputDuration(unknown, video({ trim: { start: 1, end: 4 } }))).toBe(3)
  })
})

it('changes neither input', () => {
  const probe = structuredClone(mts)
  const settings = video({ preset: '720p', trim: { start: 2, end: 1 } })
  const before = structuredClone(settings)
  buildFfmpegArgs(probe, settings)
  expect(probe).toEqual(mts)
  expect(settings).toEqual(before)
})
