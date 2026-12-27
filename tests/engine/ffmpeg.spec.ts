import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '../support/test'
import { SAFARI_CRASH } from '../support/known-issues'
import type { FfmpegEngine, ProbeResult } from '../../src/engines/ffmpeg/types'
import { serveCore } from '../support/ffmpeg-core'

const FIXTURES = ['sample.mts', 'sample-188.mts', 'clip.mp4', 'hevc.mp4', 'upright.mp4']
const COPY = ['-i', '/in/input', '-c:v', 'copy', '-c:a', 'aac', '-movflags', '+faststart']
const SLOW_ENCODE = ['-i', '/in/input', '-c:v', 'libx264', '-preset', 'medium', '-c:a', 'aac']
const SMALL_ENCODE = ['-i', '/in/input', '-vf', 'scale=-2:180', '-c:v', 'libx264', '-c:a', 'aac']

interface Setup {
  threads?: boolean
  /** Makes ffprobe fail, or mounting, so that the other way is taken. */
  without?: 'ffprobe' | 'mount'
}

/** Keeps a real engine and the fixtures in the page. */
async function open(page: Page, setup: Setup = {}) {
  await page.goto('/')
  const files = Object.fromEntries(
    FIXTURES.map((name) => [name, readFileSync(`tests/fixtures/${name}`).toString('base64')]),
  )
  await page.evaluate(
    async ({ files, setup }) => {
      const client = '/src/engines/ffmpeg/client.ts'
      const library = '/node_modules/@ffmpeg/ffmpeg/dist/esm/index.js'
      const { createFfmpegEngine } = await import(/* @vite-ignore */ client)
      const { FFmpeg } = await import(/* @vite-ignore */ library)
      const engine = createFfmpegEngine({
        ...(setup.threads === false && { isolated: () => false }),
        ...(setup.without && {
          createFFmpeg() {
            const ffmpeg = new FFmpeg()
            if (setup.without === 'ffprobe') ffmpeg.ffprobe = async () => 1
            else ffmpeg.mount = async () => false
            return ffmpeg
          },
        }),
      })
      const fixtures = Object.entries(files).map(([name, data]) => {
        const bytes = Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0))
        return [name, new File([bytes], name)]
      })
      Object.assign(window, { engine, fixtures: Object.fromEntries(fixtures) })
    },
    { files, setup },
  )
}

type Harness = Window & { engine: FfmpegEngine; fixtures: Record<string, File> }

const probeAll = (page: Page) =>
  page.evaluate(async (names) => {
    const { engine, fixtures } = window as unknown as Harness
    const results: ProbeResult[] = []
    for (const name of names) results.push(await engine.probe(fixtures[name]!))
    return results
  }, FIXTURES)

/** Runs a command and looks at what came out. */
const convert = (page: Page, name: string, args: string[], extension = 'mp4') =>
  page.evaluate(
    async ({ name, args, extension }) => {
      const { engine, fixtures } = window as unknown as Harness
      const progress: number[] = []
      const blob = await engine.run(
        { file: fixtures[name]!, args: [...args, `/out/output.${extension}`], duration: 3 },
        { signal: new AbortController().signal, onProgress: (p) => progress.push(p) },
      )
      const text = new TextDecoder('latin1').decode(await blob.arrayBuffer())
      return {
        type: blob.type,
        size: blob.size,
        progress,
        moovFirst: text.indexOf('moov') < text.indexOf('mdat'),
        probe: await engine.probe(new File([blob], 'out.mp4')),
      }
    },
    { name, args, extension },
  )

test.beforeEach(async ({ context }) => {
  test.setTimeout(120_000)
  await serveCore(context)
})

const H264_1080 = { codec: 'h264', width: 1920, height: 1080, fps: 25, interlaced: true }
const PHONE = { width: 640, height: 360, fps: 30, interlaced: false }
const EXPECTED = [
  { container: 'mpegts', video: H264_1080, audio: { codec: 'ac3', channels: 1 } },
  { container: 'mpegts', video: H264_1080, audio: { codec: 'ac3', channels: 1 } },
  { video: { codec: 'h264', ...PHONE }, audio: { codec: 'aac', sampleRate: 44100 } },
  { video: { codec: 'hevc', ...PHONE }, audio: { codec: 'aac' } },
  // Stored as 1920x1080 with a quarter turn.
  { video: { codec: 'h264', width: 1080, height: 1920 }, audio: { codec: 'aac' } },
]

for (const threads of [true, false]) {
  test.describe(
    threads ? 'with threads' : 'single-threaded',
    { tag: threads ? SAFARI_CRASH : [] },
    () => {
      test('probes, converts, and recovers from a cancel and a corrupt file', async ({ page }) => {
        await open(page, { threads })

        const probes = await probeAll(page)
        expect(probes).toMatchObject(EXPECTED)
        expect(await page.evaluate(() => (window as unknown as Harness).engine.status())).toEqual({
          state: 'ready',
          mode: threads ? 'mt' : 'st',
        })
        expect(
          await page.evaluate(() => (window as unknown as Harness).engine.mountsInputs()),
        ).toBe(true)

        const copy = await convert(page, 'sample.mts', COPY)
        expect(copy).toMatchObject({ type: 'video/mp4', moovFirst: true })
        expect(copy.probe).toMatchObject({
          video: { codec: 'h264', width: 1920, height: 1080 },
          audio: { codec: 'aac' },
        })

        const cancelled = await page.evaluate(async (args) => {
          const { engine, fixtures } = window as unknown as Harness
          const cancel = new AbortController()
          const progress: number[] = []
          let at = 0
          const running = engine.run(
            { file: fixtures['sample.mts']!, args: [...args, '/out/output.mp4'], duration: 3 },
            {
              signal: cancel.signal,
              onProgress(percent) {
                progress.push(percent)
                if (cancel.signal.aborted) return
                at = performance.now()
                cancel.abort()
              },
            },
          )
          const queued = engine.probe(fixtures['clip.mp4']!)
          const name = await running.then(
            () => 'finished',
            (error: Error) => error.name,
          )
          const waited = performance.now() - at
          return { name, waited, progress, queued: (await queued).video?.codec }
        }, SLOW_ENCODE)
        expect(cancelled).toMatchObject({ name: 'AbortError', queued: 'h264' })
        expect(cancelled.progress).toHaveLength(1)
        expect(cancelled.waited).toBeLessThan(2000)

        const corrupt = await page.evaluate(async () => {
          const { engine, fixtures } = window as unknown as Harness
          const noise = new Uint8Array(50_000).map((_, i) => (i * 7919) % 251)
          const half = fixtures['clip.mp4']!.slice(0, 20_000)
          const failures = []
          for (const file of [new File([noise], 'noise.mp4'), new File([half], 'half.mp4')]) {
            const failed = (error: Error & { log: string }) => ({
              message: error.message,
              logged: error.log.length > 0,
            })
            failures.push(await engine.probe(file).then(() => null, failed))
            failures.push(
              await engine
                .run(
                  { file, args: ['-i', '/in/input', '/out/output.mp4'], duration: null },
                  { signal: new AbortController().signal, onProgress: () => {} },
                )
                .then(() => null, failed),
            )
          }
          return failures
        })
        const unreadable = { message: expect.stringContaining("couldn't be read"), logged: true }
        expect(corrupt).toEqual([unreadable, unreadable, unreadable, unreadable])

        const encoded = await convert(page, 'clip.mp4', SMALL_ENCODE)
        expect(encoded.probe.video).toMatchObject({ codec: 'h264', width: 320, height: 180 })
        expect(encoded.progress).toEqual([...encoded.progress].sort((a, b) => a - b))
        expect(encoded.progress.every((p) => p >= 0 && p <= 99)).toBe(true)
      })
    },
  )
}

test('the log parser gives the same answer as ffprobe', async ({ page }) => {
  await open(page)
  const expected = await probeAll(page)
  await open(page, { without: 'ffprobe' })
  expect(await probeAll(page)).toEqual(expected)
})

test('copies the input into memory when it cannot be mounted', async ({ page }) => {
  await open(page, { without: 'mount' })
  for (const name of ['clip.mp4', 'hevc.mp4']) {
    const output = await convert(page, name, COPY, 'mov')
    expect(output.type).toBe('video/quicktime')
    expect(output.probe.audio?.codec).toBe('aac')
  }
  expect(await page.evaluate(() => (window as unknown as Harness).engine.mountsInputs())).toBe(
    false,
  )
})
