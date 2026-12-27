// Every audio format, through the real engine with the arguments the app builds.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '../support/test'
import type {
  AudioFormat,
  AudioSettings,
  FfmpegEngine,
  ProbeResult,
} from '../../src/engines/ffmpeg/types'
import { serveCore } from '../support/ffmpeg-core'

const FIXTURES = ['sample.mts', 'tagged.mp3', 'voice.m4a', 'tone.wav']
const FORMATS: AudioFormat[] = ['mp3', 'm4a', 'wav', 'flac', 'ogg']
const CODECS = { mp3: 'mp3', m4a: 'aac', wav: 'pcm_s16le', flac: 'flac', ogg: 'opus' }
const TAGS = { title: 'Test song', artist: 'Test artist' }

interface Output {
  probe: ProbeResult
  title?: string
  artist?: string
}

interface Harness {
  engine: FfmpegEngine
  files: Record<string, File>
  /** Runs a command on one of the files and keeps the result under `as`. */
  command: (from: string, args: string[], as: string) => Promise<File>
  convert: (from: string, settings: Partial<AudioSettings>, as: string) => Promise<Output>
}

/** Keeps a real engine and the fixtures in the page. */
async function open(page: Page, without?: 'ffprobe') {
  await page.goto('/')
  const fixtures = Object.fromEntries(
    FIXTURES.map((name) => [name, readFileSync(`tests/fixtures/${name}`).toString('base64')]),
  )
  await page.evaluate(
    async ({ fixtures, without }) => {
      const load = (path: string) => import(/* @vite-ignore */ path)
      const { createFfmpegEngine } = await load('/src/engines/ffmpeg/client.ts')
      const { buildFfmpegArgs } = await load('/src/engines/ffmpeg/buildFfmpegArgs.ts')
      const { DEFAULT_AUDIO_SETTINGS } = await load('/src/engines/ffmpeg/types.ts')
      const { FFmpeg } = await load('/node_modules/@ffmpeg/ffmpeg/dist/esm/index.js')
      const engine: FfmpegEngine = createFfmpegEngine({
        ...(without && {
          createFFmpeg() {
            const ffmpeg = new FFmpeg()
            ffmpeg.ffprobe = async () => 1
            return ffmpeg
          },
        }),
      })
      const files: Record<string, File> = {}
      for (const [name, data] of Object.entries(fixtures)) {
        files[name] = new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name)
      }
      const options = () => ({ signal: new AbortController().signal, onProgress: () => {} })

      const command: Harness['command'] = async (from, args, as) => {
        const blob = await engine.run({ file: files[from]!, args, duration: null }, options())
        return (files[as] = new File([blob], as))
      }

      /** The tags, as ffmpeg itself reads them back. Ogg has them on the stream. */
      const tags = async (name: string, probe: ProbeResult) => {
        const map = probe.container === 'ogg' ? ['-map_metadata', `0:s:${probe.audio!.index}`] : []
        const args = ['-i', '/in/input', ...map, '-f', 'ffmetadata', '/out/output.txt']
        const text = await (await command(name, args, `${name}.txt`)).text()
        const read = (key: string) => new RegExp(`^${key}=(.*)$`, 'im').exec(text)?.[1]
        return { title: read('title'), artist: read('artist') }
      }

      const convert: Harness['convert'] = async (from, changes, as) => {
        const settings = { ...DEFAULT_AUDIO_SETTINGS, ...changes }
        const args = buildFfmpegArgs(await engine.probe(files[from]!), settings)
        await command(from, args, as)
        const probe = await engine.probe(files[as]!)
        return { probe, ...(await tags(as, probe)) }
      }

      Object.assign(window, { engine, files, command, convert })
    },
    { fixtures, without },
  )
}

interface Step {
  from: string
  settings: Partial<AudioSettings> & { format: AudioFormat }
}

/** Converts in order. A later step can start from `<from>-><format>`, an earlier result. */
const run = (page: Page, steps: Step[]) =>
  page.evaluate(async (steps) => {
    const { convert } = window as unknown as Harness
    const results: (Output & { step: string })[] = []
    for (const { from, settings } of steps) {
      const step = `${from}->${settings.format}`
      try {
        results.push({ step, ...(await convert(from, settings, step)) })
      } catch (error) {
        const { message, log } = error as Error & { log?: string }
        throw new Error(`${step} ${JSON.stringify(settings)}: ${message}\n${log}`)
      }
    }
    return results
  }, steps)

const each = (from: string, settings: Partial<AudioSettings> = {}): Step[] =>
  FORMATS.map((format) => ({ from, settings: { ...settings, format } }))

test.beforeEach(async ({ context }) => {
  test.setTimeout(120_000)
  await serveCore(context)
})

test('makes each format from a camera clip and a song', async ({ page }) => {
  await open(page)
  const results = await run(page, [...each('sample.mts'), ...each('tagged.mp3')])
  for (const [i, { probe, title, artist, step }] of results.entries()) {
    const format = FORMATS[i % FORMATS.length]!
    expect(probe.audio?.codec, step).toBe(CODECS[format])
    expect(probe.video, step).toBeNull()
    expect(probe.duration, step).toBeCloseTo(3, 0)
    const song = step.startsWith('tagged')
    if (song) expect({ title, artist }, step).toEqual(TAGS)
    const covered = song && (format === 'mp3' || format === 'm4a')
    expect(probe.cover?.codec, step).toBe(covered ? 'mjpeg' : undefined)
  }
})

test('evens out the loudness in each format', async ({ page }) => {
  await open(page)
  const results = await run(page, each('tagged.mp3', { normalise: true }))
  expect(results.map((r) => [r.probe.audio?.codec, r.probe.audio?.sampleRate])).toEqual([
    ['mp3', 44100],
    ['aac', 44100],
    ['pcm_s16le', 44100],
    ['flac', 44100],
    ['opus', 48000],
  ])
})

test('takes 5.1, 96 kHz and mono sources with any settings', async ({ page }) => {
  await open(page)
  const made = await page.evaluate(async () => {
    const { command, engine } = window as unknown as Harness
    const surround = await command(
      'sample.mts',
      ['-i', '/in/input', '-c:v', 'copy', '-c:a', 'ac3', '-ac', '6', '/out/output.mts'],
      'surround.mts',
    )
    const fine = await command(
      'tone.wav',
      ['-i', '/in/input', '-ar', '96000', '/out/output.wav'],
      'fine.wav',
    )
    return [await engine.probe(surround), await engine.probe(fine)]
  })
  expect(made).toMatchObject([
    { audio: { codec: 'ac3', channels: 6 } },
    { audio: { sampleRate: 96000, channels: 2 } },
  ])

  // voice.m4a and sample.mts are mono, tone.wav is stereo.
  const settings: Partial<AudioSettings>[] = [
    {},
    { normalise: true },
    { preset: 'high', audioBitrate: 320 },
    { preset: 'voice', sampleRate: 44100, normalise: true },
    { audioBitrate: 96, channels: 2, sampleRate: 48000 },
  ]
  const sources = ['surround.mts', 'fine.wav', 'voice.m4a']
  const results = await run(
    page,
    sources.flatMap((from) => settings.flatMap((s) => each(from, s))),
  )
  expect(results).toHaveLength(sources.length * settings.length * FORMATS.length)
  for (const { probe, step } of results) expect(probe.audio, step).toBeTruthy()
})

for (const trimmed of [false, true]) {
  test(`keeps tags and cover from MP3 to M4A and back${trimmed ? ', trimmed' : ''}`, async ({
    page,
  }) => {
    await open(page)
    const cut = (start: number, end: number) => (trimmed ? { trim: { start, end } } : {})
    const results = await run(page, [
      { from: 'tagged.mp3', settings: { format: 'm4a', ...cut(1, 3) } },
      { from: 'tagged.mp3->m4a', settings: { format: 'mp3', ...cut(0.5, 1.5) } },
    ])
    for (const { probe, title, artist, step } of results) {
      expect({ title, artist }, step).toEqual(TAGS)
      expect(probe.cover?.codec, step).toBe('mjpeg')
    }
    const lengths = results.map((r) => Math.round(r.probe.duration!))
    expect(lengths).toEqual(trimmed ? [2, 1] : [3, 3])
  })
}

test('carries tags into OGG and out again', async ({ page }) => {
  await open(page)
  const results = await run(page, [
    { from: 'tagged.mp3', settings: { format: 'ogg' } },
    { from: 'tagged.mp3->ogg', settings: { format: 'mp3' } },
    { from: 'tagged.mp3->ogg', settings: { format: 'ogg' } },
    { from: 'tagged.mp3->ogg', settings: { format: 'flac' } },
  ])
  for (const { title, artist, step } of results) expect({ title, artist }, step).toEqual(TAGS)
})

test('gets a 16-bit WAV back bit for bit through FLAC', async ({ page }) => {
  await open(page)
  await run(page, [
    { from: 'tone.wav', settings: { format: 'flac' } },
    { from: 'tone.wav->flac', settings: { format: 'wav' } },
  ])
  const [before, after] = await page.evaluate(async () => {
    const { files } = window as unknown as Harness
    /** The samples: what the "data" chunk holds. */
    const samples = async (name: string) => {
      const view = new DataView(await files[name]!.arrayBuffer())
      for (let at = 12; at < view.byteLength; at += 8 + view.getUint32(at + 4, true)) {
        if (view.getUint32(at) !== 0x64617461) continue
        return [...new Uint8Array(view.buffer, at + 8, view.getUint32(at + 4, true))]
      }
      return []
    }
    return [await samples('tone.wav'), await samples('tone.wav->flac->wav')]
  })
  expect(before!.length).toBe(176400)
  expect(after).toEqual(before)
})

test('the log parser finds a cover as ffprobe does', async ({ page }) => {
  const probes = async (without?: 'ffprobe') => {
    await open(page, without)
    return page.evaluate(async () => {
      const { convert, engine, files } = window as unknown as Harness
      const made = await convert('tagged.mp3', { format: 'm4a' }, 'song.m4a')
      return [await engine.probe(files['tagged.mp3']!), made.probe]
    })
  }
  const expected = await probes()
  expect(expected.map((p) => p.cover?.codec)).toEqual(['mjpeg', 'mjpeg'])
  expect(await probes('ffprobe')).toEqual(expected)
})
