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
import { cancelRun, startRun } from '../../src/queue/scheduler'
import { batchAudio, batchVideo, setBatchAudio, setBatchVideo } from '../../src/queue/settings'
import { useQueue } from '../../src/queue/store'

const context = { signal: new AbortController().signal, onProgress: () => {} }
const jobs = () => useQueue.getState().jobs
const add = (...names: string[]) => addTo('video', ...names)
const addTo = (tool: 'video' | 'audio', ...names: string[]) =>
  useQueue.getState().addDetected(
    tool,
    names.map((name) => ({
      file: new File([name], name),
      detected: { kind: 'video', format: 'mts' },
    })),
  )
const DEFAULTS = batchVideo()
const small = { ...DEFAULTS, preset: 'smaller' as const, format: 'MOV' }
const AUDIO = batchAudio()
const VOICE = { ...AUDIO, preset: 'voice' as const, format: 'M4A' }
/** Runs until it is stopped, and then gives its engine slot back. */
const never: Runner = (_, { signal }) =>
  new Promise((_resolve, reject) =>
    signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
  )

/** Starts the first file and stops there: what is stored is what a crash would leave. */
function crashDuring(batch = small) {
  void withRecovery(never, { tool: 'video', batch })(jobs()[0]!, context)
}

beforeEach(() => {
  localStorage.clear()
  useQueue.setState({ jobs: [] })
  setBatchVideo(DEFAULTS)
  setBatchAudio(AUDIO)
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
      tool: 'video',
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
    await withRecovery(watched, { tool: 'video', batch: small })(jobs()[0]!, {
      ...context,
      signal,
    }).catch(() => {})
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
    const run = withRecovery(async () => result, { tool: 'video', batch: small })
    expect(await run(jobs()[0]!, context)).toBe(result)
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

describe('audio runs', () => {
  const audioRun = (runner: Runner) => withRecovery(runner, { tool: 'audio', batch: VOICE })

  it('say which tool they were, and get their settings and files back', () => {
    addTo('audio', 'a.mp3')
    const own = { ...VOICE, format: 'WAV' }
    useQueue.getState().updateJob(jobs()[0]!.id, { settings: own })
    void audioRun(never)(jobs()[0]!, context)
    const unfinished = readUnfinished()!
    expect(unfinished).toMatchObject({ tool: 'audio', batch: VOICE })

    useQueue.setState({ jobs: [] })
    addTo('audio', 'a.mp3')
    restoreSettings(unfinished)
    restoreCustomSettings(unfinished, [jobs()[0]!.file])
    expect(batchAudio()).toEqual(VOICE)
    expect(batchVideo()).toEqual(DEFAULTS)
    expect(jobs()[0]!.settings).toEqual(own)
  })

  it("leave a video run's entry alone, and the other way round", async () => {
    add('v.mts')
    addTo('audio', 'a.mp3')
    crashDuring()
    const result = { blob: new Blob(), ext: 'mp3' }
    await audioRun(async () => result)(jobs()[1]!, context)
    expect(readUnfinished()).toMatchObject({ tool: 'video', files: [{ name: 'v.mts' }] })

    await withRecovery(async () => result, { tool: 'video', batch: small })(jobs()[0]!, context)
    void audioRun(never)(jobs()[1]!, context)
    expect(readUnfinished()).toMatchObject({ tool: 'audio', files: [{ name: 'a.mp3' }] })
  })

  it('are written down while they wait behind a video run, until they are stopped', () => {
    add('v.mts')
    addTo('audio', 'a.mp3')
    const video = withRecovery(never, { tool: 'video', batch: small })
    void startRun('video', video)
    void startRun('audio', audioRun(never))
    const stored = () => Object.values({ ...localStorage }).join()
    expect(stored()).toContain('v.mts')
    expect(stored()).toContain('a.mp3')
    cancelRun('audio')
    expect(stored()).not.toContain('a.mp3')
    cancelRun('video')
    useQueue.setState({ jobs: [] })
  })
})

describe('a whole run', () => {
  const names = () => readUnfinished()?.files.map((f) => f.name)

  it('keeps its entry between files, and up to date as files come and go', async () => {
    addTo('audio', 'a.mp3', 'b.mp3', 'c.mp3')
    const finish: (() => void)[] = []
    const oneByOne: Runner = () =>
      new Promise((resolve) => finish.push(() => resolve({ blob: new Blob(), ext: 'mp3' })))
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => {}
    const run = startRun('audio', withRecovery(oneByOne, { tool: 'audio', batch: VOICE }))
    expect(names()).toEqual(['a.mp3', 'b.mp3', 'c.mp3'])

    useQueue.getState().removeJob(jobs()[2]!.id)
    addTo('audio', 'd.mp3')
    expect(names()).toEqual(['a.mp3', 'b.mp3', 'd.mp3'])

    // A video run takes the engine next, so b.mp3 has to wait for it.
    add('v.mts')
    const video = startRun('video', withRecovery(oneByOne, { tool: 'video', batch: small }))
    const removed = vi.spyOn(Storage.prototype, 'removeItem')
    finish.shift()!()
    await vi.waitFor(() => expect(finish).toHaveLength(1))
    const audioEntry = JSON.parse(localStorage.getItem('unfinished-2-audio')!)
    expect(audioEntry).toMatchObject({ files: [{ name: 'b.mp3' }, { name: 'd.mp3' }], done: 1 })
    expect(removed).not.toHaveBeenCalledWith('unfinished-2-audio')
    removed.mockRestore()

    while (jobs().some((j) => j.status !== 'done')) {
      finish.shift()?.()
      await new Promise((resolve) => setTimeout(resolve))
    }
    await Promise.all([run, video])
    expect(readUnfinished()).toBeNull()
  })

  it('neither ends nor moves on for a moment after a failure, in case the page is closing', async () => {
    vi.useFakeTimers()
    addTo('audio', 'a.mp3', 'b.mp3')
    let calls = 0
    const fails: Runner = () => {
      calls++
      return Promise.reject(new Error('no'))
    }
    const run = startRun('audio', withRecovery(fails, { tool: 'audio', batch: VOICE }))
    await vi.advanceTimersByTimeAsync(999)
    expect(calls).toBe(1)
    expect(names()).toEqual(['a.mp3', 'b.mp3'])
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toBe(2)
    expect(names()).toEqual(['b.mp3'])
    await vi.advanceTimersByTimeAsync(1000)
    await run
    expect(readUnfinished()).toBeNull()
    vi.useRealTimers()
  })

  it('that was stopped does not clear the entry of the next one', async () => {
    addTo('audio', 'a.mp3')
    let started = 0
    const stops: Runner = (_, { signal }) =>
      new Promise((_resolve, reject) => {
        started++
        signal.addEventListener('abort', () => setTimeout(() => reject(new Error('stopped')), 20))
      })
    const start = () => startRun('audio', withRecovery(stops, { tool: 'audio', batch: VOICE }))
    void start()
    cancelRun('audio')
    expect(readUnfinished()).toBeNull()
    void start()
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(started).toBe(2)
    expect(names()).toEqual(['a.mp3'])
    cancelRun('audio')
  })
})

it('drops an entry from the version before audio', () => {
  const old = { files: [{ name: 'a.mts', size: 1 }], batch: DEFAULTS, done: 0 }
  localStorage.setItem('unfinished-video-1', JSON.stringify(old))
  expect(readUnfinished()).toBeNull()
  expect(localStorage.length).toBe(0)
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
