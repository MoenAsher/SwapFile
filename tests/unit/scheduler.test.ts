import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConversionError, UNREADABLE } from '../../src/lib/errors'
import { warnOnUnload } from '../../src/lib/unload'
import { holdWakeLock } from '../../src/lib/wakelock'
import type { Runner, RunnerResult } from '../../src/queue/contracts'
import { cancelJob, cancelRun, resetJobs, startRun, useRuns } from '../../src/queue/scheduler'
import { useQueue } from '../../src/queue/store'
import type { Job, ToolId } from '../../src/queue/types'

const locks = vi.hoisted(() => ({ wake: 0, unload: 0 }))
vi.mock('../../src/lib/wakelock', () => ({
  holdWakeLock: vi.fn(() => {
    locks.wake++
    return () => locks.wake--
  }),
}))
vi.mock('../../src/lib/unload', () => ({
  warnOnUnload: vi.fn(() => {
    locks.unload++
    return () => locks.unload--
  }),
}))

interface Call {
  job: Job
  signal: AbortSignal
  onProgress: (percent: number) => void
  resolve: (result?: Partial<RunnerResult>) => void
  reject: (error: unknown) => void
}

/** A runner that settles only when the test says so, even after an abort. */
function fake() {
  const calls: Call[] = []
  const runner: Runner = (job, { signal, onProgress }) =>
    new Promise((resolve, reject) => {
      calls.push({
        job,
        signal,
        onProgress,
        resolve: (result) => resolve({ blob: new Blob(['o']), ext: 'jpg', ...result }),
        reject,
      })
    })
  return { calls, runner, names: () => calls.map((c) => c.job.file.name) }
}

const flush = () => new Promise((r) => setTimeout(r))
const q = () => useQueue.getState()
const jobs = (tool: ToolId = 'pictures') => q().jobs.filter((j) => j.tool === tool)
const statuses = (tool?: ToolId) => jobs(tool).map((j) => j.status)

function add(tool: ToolId, ...names: string[]) {
  q().addDetected(
    tool,
    names.map((name) => ({
      file: new File(['x'], name),
      detected: {
        kind: tool === 'video' ? 'video' : tool === 'audio' ? 'audio' : 'image',
        format: 'x',
      },
    })),
  )
}
const many = (n: number) => Array.from({ length: n }, (_, i) => `${i}.heic`)

/** Settles every call in order until the runner stops being asked. */
async function drain(calls: Call[], from = 0) {
  for (let i = from; i < calls.length; i++) {
    calls[i]!.resolve()
    await flush()
  }
}

function expectReleased() {
  expect(locks).toEqual({ wake: 0, unload: 0 })
  expect(useRuns.getState().startedAt).toEqual({})
}

beforeEach(() => {
  useQueue.setState({ jobs: [] })
  vi.clearAllMocks()
})
// Every test must leave the scheduler idle.
afterEach(expectReleased)

describe('limits', () => {
  it('never runs more than 4 pictures at once', async () => {
    add('pictures', ...many(10))
    const { calls, runner } = fake()
    const run = startRun('pictures', runner)
    expect(calls).toHaveLength(4)
    for (let i = 0; i < 10; i++) {
      calls[i]!.resolve()
      await flush()
      expect(statuses().filter((s) => s === 'converting').length).toBeLessThanOrEqual(4)
      expect(calls.length).toBe(Math.min(10, i + 5))
    }
    expect(await run).toEqual({ done: 10, failed: 0, cancelled: 0 })
  })

  it('lets concurrency lower the limit but not raise it', async () => {
    add('pictures', ...many(6))
    const low = fake()
    const first = startRun('pictures', low.runner, 2)
    expect(low.calls).toHaveLength(2)
    await drain(low.calls)
    await first
    resetJobs('pictures')
    const high = fake()
    const second = startRun('pictures', high.runner, 9)
    expect(high.calls).toHaveLength(4)
    await drain(high.calls)
    await second
  })

  it('shares one slot between video and audio', async () => {
    add('video', 'a.mp4', 'b.mp4')
    add('audio', 'c.mp3')
    const video = fake()
    const audio = fake()
    const first = startRun('video', video.runner)
    const second = startRun('audio', audio.runner)
    expect([video.calls.length, audio.calls.length]).toEqual([1, 0])
    await drain(video.calls)
    expect([video.calls.length, audio.calls.length]).toEqual([2, 1])
    await drain(audio.calls)
    await Promise.all([first, second])
  })

  it('gives PDF tools one slot between them', async () => {
    add('pdf/from-images', 'a.jpg', 'b.jpg')
    const { calls, runner } = fake()
    const run = startRun('pdf/from-images', runner)
    expect(calls).toHaveLength(1)
    await drain(calls)
    await run
  })
})

describe('a run', () => {
  it('moves a job through converting to done, clamping progress', async () => {
    add('pictures', 'a.heic')
    const { calls, runner } = fake()
    const run = startRun('pictures', runner)
    expect(useRuns.getState().startedAt.pictures).toEqual(expect.any(Number))
    expect(jobs()[0]).toMatchObject({ status: 'converting', progress: null })
    expect(jobs()[0]!.startedAt).toEqual(expect.any(Number))
    expect(locks).toEqual({ wake: 1, unload: 1 })
    calls[0]!.onProgress(150)
    expect(jobs()[0]!.progress).toBe(99)
    calls[0]!.onProgress(-3)
    expect(jobs()[0]!.progress).toBe(0)
    calls[0]!.resolve({ note: 'Resized.' })
    await run
    expect(jobs()[0]).toMatchObject({ status: 'done', progress: 100, note: 'Resized.' })
    expect(jobs()[0]!.output).toMatchObject({ name: 'a.jpg', url: expect.any(String) })
    calls[0]!.onProgress(5)
    expect(jobs()[0]!.progress).toBe(100)
  })

  it('returns the same promise while running, and converts files added meanwhile', async () => {
    add('pictures', 'a.heic')
    const { calls, runner, names } = fake()
    const run = startRun('pictures', runner)
    expect(startRun('pictures', runner)).toBe(run)
    add('pictures', 'b.heic')
    expect(names()).toEqual(['a.heic', 'b.heic'])
    await drain(calls)
    expect(await run).toEqual({ done: 2, failed: 0, cancelled: 0 })
    expect(holdWakeLock).toHaveBeenCalledTimes(1)
    expect(warnOnUnload).toHaveBeenCalledTimes(1)
  })

  it('resolves at once with nothing to do', async () => {
    expect(await startRun('pictures', fake().runner)).toEqual({ done: 0, failed: 0, cancelled: 0 })
  })

  it('holds the locks until the last run ends', async () => {
    add('pictures', 'a.heic')
    add('video', 'b.mp4')
    const pictures = fake()
    const video = fake()
    const first = startRun('pictures', pictures.runner)
    const second = startRun('video', video.runner)
    await drain(pictures.calls)
    await first
    expect(locks).toEqual({ wake: 1, unload: 1 })
    await drain(video.calls)
    await second
  })

  it('carries on past failures, including a runner that throws', async () => {
    add('pictures', 'a.heic', 'b.heic', 'c.heic')
    const { calls, runner } = fake()
    const run = startRun('pictures', (job, ctx) => {
      if (job.file.name === 'c.heic') throw new Error('boom')
      return runner(job, ctx)
    })
    calls[0]!.reject(new ConversionError('Too big.', 'log tail'))
    calls[1]!.resolve()
    expect(await run).toEqual({ done: 1, failed: 2, cancelled: 0 })
    expect(statuses()).toEqual(['failed', 'done', 'failed'])
    expect(jobs()[0]!.error).toEqual({ message: 'Too big.', log: 'log tail' })
    expect(jobs()[2]!.error).toEqual({ message: UNREADABLE, log: 'Error: boom' })
  })

  it('keeps output names unique when jobs finish together', async () => {
    add('pictures', 'a.heic', 'a.heic', 'A.png')
    const { calls, runner } = fake()
    const run = startRun('pictures', runner)
    calls.forEach((c) => c.resolve())
    await run
    expect(jobs().map((j) => j.output?.name)).toEqual(['a.jpg', 'a (2).jpg', 'A (3).jpg'])
  })
})

describe('cancelling', () => {
  it('puts one job back to waiting and frees its slot only once it settles', async () => {
    add('video', 'a.mp4', 'b.mp4')
    const { calls, runner, names } = fake()
    const run = startRun('video', runner)
    cancelJob(jobs('video')[0]!.id)
    expect(calls[0]!.signal.aborted).toBe(true)
    expect(jobs('video')[0]).toMatchObject({ status: 'waiting', progress: 0 })
    calls[0]!.onProgress(50)
    expect(jobs('video')[0]!.progress).toBe(0)
    expect(calls).toHaveLength(1)
    calls[0]!.resolve()
    await flush()
    expect(jobs('video')[0]!.output).toBeUndefined()
    expect(names()).toEqual(['a.mp4', 'b.mp4'])
    await drain(calls, 1)
    expect(await run).toEqual({ done: 1, failed: 0, cancelled: 1 })
    expect(statuses('video')).toEqual(['waiting', 'done'])
  })

  it('cancels everything, keeping finished files', async () => {
    add('pictures', ...many(6))
    const { calls, runner } = fake()
    const run = startRun('pictures', runner)
    calls[0]!.resolve()
    await flush()
    cancelRun('pictures')
    expect(useRuns.getState().startedAt).toEqual({})
    expect(statuses()).toEqual(['done', ...Array(5).fill('waiting')])
    expect(calls.slice(1).every((c) => c.signal.aborted)).toBe(true)
    calls.slice(1).forEach((c) => c.reject(new DOMException('', 'AbortError')))
    expect(await run).toEqual({ done: 1, failed: 0, cancelled: 4 })
    expect(calls).toHaveLength(5)
    expect(statuses()).toEqual(['done', ...Array(5).fill('waiting')])
  })

  it('can start again before the cancelled runner has settled', async () => {
    add('video', 'a.mp4')
    const first = fake()
    const old = startRun('video', first.runner)
    cancelRun('video')
    const second = fake()
    const next = startRun('video', second.runner)
    expect(next).not.toBe(old)
    expect(second.calls).toHaveLength(0)
    first.calls[0]!.resolve()
    await flush()
    expect(await old).toEqual({ done: 0, failed: 0, cancelled: 1 })
    expect(second.calls).toHaveLength(1)
    await drain(second.calls)
    expect(await next).toEqual({ done: 1, failed: 0, cancelled: 0 })
  })

  it('ends a run that was still waiting for the engine', async () => {
    add('video', 'a.mp4')
    add('audio', 'b.mp3')
    const video = fake()
    const first = startRun('video', video.runner)
    const second = startRun('audio', fake().runner)
    cancelRun('audio')
    expect(await second).toEqual({ done: 0, failed: 0, cancelled: 0 })
    await drain(video.calls)
    await first
  })

  it('aborts a running job that is removed and ignores its result', async () => {
    add('video', 'a.mp4', 'b.mp4')
    const { calls, runner } = fake()
    const run = startRun('video', runner)
    q().removeJob(jobs('video')[0]!.id)
    expect(calls[0]!.signal.aborted).toBe(true)
    expect(calls).toHaveLength(1)
    calls[0]!.resolve()
    await flush()
    await drain(calls, 1)
    expect(await run).toEqual({ done: 1, failed: 0, cancelled: 1 })
    expect(jobs('video').map((j) => j.file.name)).toEqual(['b.mp4'])
  })

  it.each(['done', 'failed'] as const)(
    'keeps a cleared list empty when a cancelled job ends late, %s',
    async (end) => {
      add('video', 'a.mp4', 'b.mp4')
      const { calls, runner } = fake()
      const run = startRun('video', runner)
      const url = vi.spyOn(URL, 'createObjectURL')
      q().clearTool('video')
      expect(calls[0]!.signal.aborted).toBe(true)
      expect(useRuns.getState().startedAt.video).toBeUndefined()
      // The runner had all but finished when the list was cleared.
      calls[0]!.onProgress(99)
      if (end === 'done') calls[0]!.resolve()
      else calls[0]!.reject(new Error('late'))
      expect(await run).toEqual({ done: 0, failed: 0, cancelled: 1 })
      await flush()
      expect(jobs('video')).toEqual([])
      expect(calls).toHaveLength(1)
      expect(url).not.toHaveBeenCalled()
    },
  )

  it('aborts when the tool is cleared, and does not take files added afterwards', async () => {
    add('pictures', 'a.heic', 'b.heic')
    const { calls, runner } = fake()
    const run = startRun('pictures', runner)
    q().clearTool('pictures')
    expect(calls.every((c) => c.signal.aborted)).toBe(true)
    add('pictures', 'c.heic')
    calls.forEach((c) => c.resolve())
    expect(await run).toEqual({ done: 0, failed: 0, cancelled: 2 })
    expect(calls).toHaveLength(2)
    expect(statuses()).toEqual(['waiting'])
  })
})

it('resets finished and failed jobs and releases their output', async () => {
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  add('pictures', 'a.heic', 'b.heic')
  const { calls, runner } = fake()
  const run = startRun('pictures', runner)
  calls[0]!.resolve({ note: 'n' })
  calls[1]!.reject(new Error('x'))
  await run
  const { url } = jobs()[0]!.output!
  resetJobs('pictures')
  expect(statuses()).toEqual(['waiting', 'waiting'])
  expect(jobs().map((j) => [j.output, j.error, j.note])).toEqual(
    Array(2).fill([undefined, undefined, undefined]),
  )
  expect(revoke).toHaveBeenCalledWith(url)
  revoke.mockRestore()
})
