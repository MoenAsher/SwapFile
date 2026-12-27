// Video jobs through the real scheduler, runner and engine.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '../support/test'
import { SAFARI_CRASH } from '../support/known-issues'
import type { VideoSettings } from '../../src/engines/ffmpeg/types'
import { serveCore } from '../support/ffmpeg-core'

const read = (name: string) => readFileSync(`tests/fixtures/${name}`).toString('base64')

interface Options {
  /** Names to add; "noise.mts" isn't a video at all. */
  files: string[]
  settings?: Partial<VideoSettings>
  /** Cancels the first file as soon as it reports progress. */
  cancelFirst?: boolean
}

/** Converts the files in one run and looks inside what came out. */
async function convert(page: Page, options: Options) {
  await page.goto('/')
  return page.evaluate(
    async ({ options, sample }) => {
      const load = (path: string) => import(/* @vite-ignore */ path)
      const { useQueue } = await load('/src/queue/store.ts')
      const { startRun, cancelJob } = await load('/src/queue/scheduler.ts')
      const { mediaRunner } = await load('/src/features/media/runner.ts')
      const { loadEngine } = await load('/src/features/media/engine.ts')
      const { DEFAULT_VIDEO_SETTINGS } = await load('/src/engines/ffmpeg/types.ts')

      const bytes = Uint8Array.from(atob(sample), (c) => c.charCodeAt(0))
      const noise = new Uint8Array(50_000).map((_, i) => (i * 7919) % 251)
      useQueue.getState().addDetected(
        'video',
        options.files.map((name) => ({
          file: new File([name === 'noise.mts' ? noise : bytes], name),
          detected: { kind: 'video', format: 'mts' },
        })),
      )
      let cancelled = false
      useQueue.subscribe(({ jobs }: { jobs: { id: string; progress: number | null }[] }) => {
        const first = jobs[0]
        if (!options.cancelFirst || cancelled || !first?.progress) return
        cancelled = true
        cancelJob(first.id)
      })
      const settings = { ...DEFAULT_VIDEO_SETTINGS, ...options.settings }
      const summary = await startRun(
        'video',
        mediaRunner(() => settings),
      )

      const engine = await loadEngine()
      const jobs = []
      for (const job of useQueue.getState().jobs) {
        const { status, note, error, output } = job
        jobs.push({
          status,
          note,
          error: error?.message,
          name: output?.name,
          probe: output && (await engine.probe(new File([output.blob], output.name))),
        })
      }
      return { summary, jobs }
    },
    { options, sample: read('sample.mts') },
  )
}

const CONVERTED = {
  status: 'done',
  probe: {
    video: { codec: 'h264', width: 1920, height: 1080 },
    audio: { codec: 'aac' },
  },
}

test.beforeEach(async ({ context }) => {
  test.setTimeout(120_000)
  await serveCore(context)
})

test('converts a camera clip', async ({ page }) => {
  const { jobs } = await convert(page, { files: ['sample.mts'] })
  expect(jobs).toMatchObject([{ ...CONVERTED, name: 'sample.mp4' }])
})

test('converts the next clip after a cancel', { tag: SAFARI_CRASH }, async ({ page }) => {
  const { summary, jobs } = await convert(page, {
    files: ['a.mts', 'b.mts'],
    settings: { preset: '720p' },
    cancelFirst: true,
  })
  expect(summary).toEqual({ done: 1, failed: 0, cancelled: 1 })
  expect(jobs).toMatchObject([
    { status: 'waiting' },
    { status: 'done', probe: { video: { width: 1280, height: 720 } } },
  ])
})

test('fails a corrupt file and carries on', async ({ page }) => {
  const { jobs } = await convert(page, { files: ['noise.mts', 'sample.mts'] })
  expect(jobs).toMatchObject([
    { status: 'failed', error: expect.stringContaining("couldn't be read") },
    CONVERTED,
  ])
})

for (const format of ['mp4', 'mov', 'mkv'] as const) {
  test(`keeps the picture of a fast cut to ${format}`, { tag: SAFARI_CRASH }, async ({ page }) => {
    const { jobs } = await convert(page, {
      files: ['sample.mts'],
      settings: { format, trim: { start: 1, end: null } },
    })
    expect(jobs).toMatchObject([
      {
        status: 'done',
        note: "Re-encoded, because this clip can't be cut without it.",
        probe: { video: { codec: 'h264', width: 1920, height: 1080 } },
      },
    ])
    expect(jobs[0]!.probe!.duration).toBeGreaterThan(1.5)
    expect(jobs[0]!.probe!.duration).toBeLessThan(2.5)
  })
}
