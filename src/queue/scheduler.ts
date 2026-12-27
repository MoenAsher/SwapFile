import { create } from 'zustand'
import { ConversionError, UNREADABLE } from '../lib/errors'
import { outputName } from '../lib/filenames'
import { warnOnUnload } from '../lib/unload'
import { holdWakeLock } from '../lib/wakelock'
import type { Runner, RunnerResult, RunSummary, RunsState, Scheduler } from './contracts'
import { useQueue } from './store'
import type { Job, ToolId } from './types'

export const useRuns = create<RunsState>()(() => ({ startedAt: {} }))

/** Jobs are limited by the engine they load, whichever page they came from. */
type Engine = 'ffmpeg' | 'image' | 'pdf'
const LIMITS: Record<Engine, number> = { ffmpeg: 1, image: 4, pdf: 1 }

function engineOf(tool: ToolId): Engine {
  if (tool === 'video' || tool === 'audio') return 'ffmpeg'
  return tool === 'pictures' ? 'image' : 'pdf'
}

interface Run {
  tool: ToolId
  runner: Runner
  limit: number
  stopped: boolean
  /** Jobs cancelled one by one, which this run leaves alone. */
  skip: Set<string>
  summary: RunSummary
  promise: Promise<RunSummary>
  resolve: (summary: RunSummary) => void
}

interface Attempt {
  run: Run
  controller: AbortController
}

/** The run each tool is on. A cancelled run leaves here at once. */
const runs = new Map<ToolId, Run>()
/** Every run not yet resolved, including cancelled ones whose runners are still stopping. */
const live = new Set<Run>()
/** By job id. An entry, and so its engine slot, lasts until the runner settles. */
const inflight = new Map<string, Attempt>()

let releaseLocks: (() => void) | undefined
let pumping = false
let pumpAgain = false

const findJob = (id: string) => useQueue.getState().jobs.find((j) => j.id === id)

function syncLocks() {
  if (live.size > 0 && !releaseLocks) {
    const releaseWake = holdWakeLock()
    const releaseUnload = warnOnUnload()
    releaseLocks = () => {
      releaseWake()
      releaseUnload()
    }
  } else if (live.size === 0 && releaseLocks) {
    releaseLocks()
    releaseLocks = undefined
  }
}

const isPending = (run: Run) => (job: Job) =>
  job.tool === run.tool && job.status === 'waiting' && !run.skip.has(job.id)

/** Starts the run's next job if its engine has room. */
function startNext(run: Run): boolean {
  if (run.stopped) return false
  const engine = engineOf(run.tool)
  const attempts = [...inflight.values()]
  if (attempts.filter((a) => engineOf(a.run.tool) === engine).length >= LIMITS[engine]) return false
  if (attempts.filter((a) => a.run.tool === run.tool).length >= run.limit) return false
  // A cancelled job added back to a new run waits for its old runner to settle.
  const job = useQueue.getState().jobs.find((j) => isPending(run)(j) && !inflight.has(j.id))
  if (!job) return false
  start(run, job.id)
  return true
}

function start(run: Run, id: string) {
  const attempt: Attempt = { run, controller: new AbortController() }
  inflight.set(id, attempt)
  const { signal } = attempt.controller
  const current = () => !signal.aborted && findJob(id) !== undefined

  useQueue.getState().updateJob(id, {
    status: 'converting',
    progress: null,
    startedAt: Date.now(),
    note: undefined,
    error: undefined,
    output: undefined,
  })
  const job = findJob(id)!
  const onProgress = (percent: number) => {
    if (inflight.get(id) !== attempt || !current()) return
    useQueue.getState().updateJob(id, { progress: Math.min(99, Math.max(0, percent)) })
  }

  const settle = (apply: () => void) => {
    inflight.delete(id)
    if (current()) apply()
    pump()
  }
  void (async () => run.runner(job, { signal, onProgress }))().then(
    (result) => settle(() => finishJob(run, job, result)),
    (error: unknown) => settle(() => failJob(run, id, error)),
  )
}

function finishJob(run: Run, job: Job, { blob, ext, base, note }: RunnerResult) {
  const { jobs, updateJob } = useQueue.getState()
  const taken = jobs.flatMap((j) => (j.tool === job.tool && j.output ? [j.output.name] : []))
  run.summary.done++
  updateJob(job.id, {
    status: 'done',
    progress: 100,
    note,
    output: {
      blob,
      name: outputName(base ? `${base}.${ext}` : job.file.name, ext, taken),
      url: URL.createObjectURL(blob),
    },
  })
}

function failJob(run: Run, id: string, error: unknown) {
  run.summary.failed++
  useQueue.getState().updateJob(id, {
    status: 'failed',
    progress: 0,
    error:
      error instanceof ConversionError
        ? { message: error.message, log: error.log }
        : { message: UNREADABLE, log: String(error) },
  })
}

function finishRun(run: Run) {
  live.delete(run)
  if (runs.get(run.tool) === run) forget(run.tool)
  run.resolve(run.summary)
}

function forget(tool: ToolId) {
  runs.delete(tool)
  useRuns.setState((s) => {
    const startedAt = { ...s.startedAt }
    delete startedAt[tool]
    return { startedAt }
  })
}

/** Fills free slots and ends runs with nothing left. Safe to call from inside itself. */
function pump() {
  if (pumping) {
    pumpAgain = true
    return
  }
  pumping = true
  do {
    pumpAgain = false
    for (const run of live) {
      while (startNext(run));
      const busy = [...inflight.values()].some((a) => a.run === run)
      const pending = !run.stopped && useQueue.getState().jobs.some(isPending(run))
      if (!busy && !pending) finishRun(run)
    }
  } while (pumpAgain)
  pumping = false
  syncLocks()
}

function abort({ run, controller }: Attempt) {
  if (controller.signal.aborted) return
  run.summary.cancelled++
  controller.abort()
}

const toWaiting = (id: string) =>
  useQueue.getState().updateJob(id, { status: 'waiting', progress: 0, startedAt: undefined })

export const startRun: Scheduler['startRun'] = (tool, runner, concurrency) => {
  const existing = runs.get(tool)
  if (existing) return existing.promise

  let resolve!: Run['resolve']
  const promise = new Promise<RunSummary>((r) => (resolve = r))
  const limit = LIMITS[engineOf(tool)]
  const run: Run = {
    tool,
    runner,
    limit: Math.max(1, Math.min(limit, concurrency ?? limit)),
    stopped: false,
    skip: new Set(),
    summary: { done: 0, failed: 0, cancelled: 0 },
    promise,
    resolve,
  }
  runs.set(tool, run)
  live.add(run)
  useRuns.setState((s) => ({ startedAt: { ...s.startedAt, [tool]: Date.now() } }))
  pump()
  return promise
}

export const cancelJob: Scheduler['cancelJob'] = (id) => {
  const attempt = inflight.get(id)
  if (!attempt || attempt.controller.signal.aborted) return
  attempt.run.skip.add(id)
  abort(attempt)
  toWaiting(id)
}

export const cancelRun: Scheduler['cancelRun'] = (tool) => {
  const run = runs.get(tool)
  if (!run) return
  run.stopped = true
  forget(tool)
  const stopping = [...inflight].filter(([, a]) => a.run === run && !a.controller.signal.aborted)
  for (const [id, attempt] of stopping) {
    abort(attempt)
    toWaiting(id)
  }
  pump()
}

export const resetJobs: Scheduler['resetJobs'] = (tool) => {
  const { jobs, updateJob } = useQueue.getState()
  for (const job of jobs) {
    if (job.tool !== tool || (job.status !== 'done' && job.status !== 'failed')) continue
    updateJob(job.id, {
      status: 'waiting',
      progress: 0,
      startedAt: undefined,
      note: undefined,
      error: undefined,
      output: undefined,
    })
  }
}

// Removed jobs, cleared tools and files added mid-run all arrive through the store.
useQueue.subscribe(({ jobs }) => {
  if (live.size === 0) return
  const ids = new Set(jobs.map((j) => j.id))
  for (const [id, attempt] of inflight) if (!ids.has(id)) abort(attempt)
  for (const tool of runs.keys()) if (!jobs.some((j) => j.tool === tool)) cancelRun(tool)
  pump()
})
