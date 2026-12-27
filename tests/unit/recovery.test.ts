// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  convertingElsewhere,
  readUnfinished,
  restoreCustomSettings,
  restoreSettings,
  withRecovery,
} from '../../src/features/media/recovery'
import { isWebKit } from '../../src/features/media/saferMode'
import type { Runner } from '../../src/queue/contracts'
import { batchVideo, setBatchVideo } from '../../src/queue/settings'
import { useQueue } from '../../src/queue/store'

const context = { signal: new AbortController().signal, onProgress: () => {} }
const jobs = () => useQueue.getState().jobs
const add = (...names: string[]) =>
  useQueue.getState().addDetected(
    'video',
    names.map((name) => ({
      file: new File([name], name),
      detected: { kind: 'video', format: 'mts' },
    })),
  )
const DEFAULTS = batchVideo()
const small = { ...DEFAULTS, preset: 'smaller' as const, format: 'MOV' }

/** Starts the first file and stops there: what is stored is what a crash would leave. */
function crashDuring(batch = small) {
  void withRecovery(() => new Promise(() => {}), batch)(jobs()[0]!, context)
}

beforeEach(() => {
  localStorage.clear()
  useQueue.setState({ jobs: [] })
  setBatchVideo(DEFAULTS)
})

describe('the entry', () => {
  it('names the files that were not finished, their sizes and the settings', () => {
    add('a.mts', 'b.mts', 'done.mts', 'bad.mts')
    const [a, b, done, bad] = jobs()
    const { updateJob } = useQueue.getState()
    updateJob(a!.id, { status: 'converting' })
    updateJob(b!.id, { settings: DEFAULTS })
    updateJob(done!.id, { status: 'done' })
    updateJob(bad!.id, { status: 'failed' })
    crashDuring()
    expect(readUnfinished()).toEqual({
      files: [
        { name: 'a.mts', size: 5 },
        { name: 'b.mts', size: 5, settings: DEFAULTS },
      ],
      batch: small,
      done: 1,
    })
  })

  /** What is stored while the file converts, and right after `runner` has settled. */
  async function runWith(runner: Runner, signal = context.signal) {
    let during: unknown
    const watched: Runner = (job, ctx) => {
      during = readUnfinished()
      return runner(job, ctx)
    }
    await withRecovery(watched, small)(jobs()[0]!, { ...context, signal }).catch(() => {})
    return { during, after: readUnfinished() }
  }

  it('is there during a job and gone once it finishes or is cancelled', async () => {
    add('a.mts')
    const finished = await runWith(async () => ({ blob: new Blob(), ext: 'mp4' }))
    expect(finished).toEqual({ during: expect.anything(), after: null })
    const cancelled = await runWith(
      () => Promise.reject(new DOMException('', 'AbortError')),
      AbortSignal.abort(),
    )
    expect(cancelled).toEqual({ during: expect.anything(), after: null })
  })

  it('outlives a failure for a moment, in case the page is closing', async () => {
    vi.useFakeTimers()
    add('a.mts')
    let settled = false
    const run = runWith(() => Promise.reject(new Error('no'))).then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(999)
    // Not settled either, or the queue would start the next file and write over the entry.
    expect(settled).toBe(false)
    expect(readUnfinished()).not.toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    await run
    expect(readUnfinished()).toBeNull()
    vi.useRealTimers()
  })

  it('does not get in the way when storage is blocked', async () => {
    add('a.mts')
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const result = { blob: new Blob(), ext: 'mp4' }
    expect(await withRecovery(async () => result, small)(jobs()[0]!, context)).toBe(result)
    blocked.mockRestore()
  })

  it.each([
    '{',
    '7',
    '{}',
    '{"files":[]}',
    '{"files":[{"name":"a"}]}',
    '{"files":[null],"batch":{"preset":"fast"}}',
  ])('is ignored when it reads %s', (text) => {
    crashDuringWith(text)
    expect(readUnfinished()).toBeNull()
  })
})

/** Leaves this in the entry's place. */
function crashDuringWith(text: string) {
  add('a.mts')
  crashDuring()
  localStorage.setItem(localStorage.key(0)!, text)
}

describe('putting it back', () => {
  it("restores the batch settings, and a file's own by name and size", () => {
    add('a.mts', 'b.mts')
    useQueue.getState().updateJob(jobs()[1]!.id, { settings: { ...DEFAULTS, mute: true } })
    crashDuring()
    const unfinished = readUnfinished()!

    useQueue.setState({ jobs: [] })
    add('a.mts', 'b.mts')
    useQueue.getState().addDetected('video', [
      {
        file: new File(['longer than before'], 'b.mts'),
        detected: { kind: 'video', format: 'mts' },
      },
    ])
    restoreSettings(unfinished)
    restoreCustomSettings(
      unfinished,
      jobs().map((j) => j.file),
    )
    expect(batchVideo()).toEqual(small)
    expect(jobs().map((j) => j.settings)).toEqual([
      undefined,
      { ...DEFAULTS, mute: true },
      undefined,
    ])
  })
})

it('asks right away where the browser has no locks', async () => {
  expect(await convertingElsewhere()).toBe(false)
})

it.each([
  [
    true,
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  ],
  [
    true,
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1',
  ],
  [
    true,
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  ],
  [
    false,
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  ],
  [
    false,
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
  ],
  [false, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:132.0) Gecko/20100101 Firefox/132.0'],
])('isWebKit is %s for %s', (expected, userAgent) => {
  expect(isWebKit({ userAgent } as Navigator)).toBe(expected)
})
