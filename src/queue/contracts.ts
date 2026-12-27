// Contract between the queue scheduler and the tool pages. Types only.
import type { Job, ToolId } from './types'

export interface RunnerResult {
  blob: Blob
  /** New extension without the dot, e.g. "jpg". */
  ext: string
  /** The result's name without extension, when the source's own would mislead. */
  base?: string
  note?: string
}

/**
 * Converts one job. Rejects with ConversionError for a readable failure. Must stop, and reject
 * with an AbortError, when `signal` aborts.
 */
export type Runner = (
  job: Job,
  ctx: { signal: AbortSignal; onProgress: (percent: number) => void },
) => Promise<RunnerResult>

export interface RunSummary {
  done: number
  failed: number
  cancelled: number
}

export interface Scheduler {
  /**
   * Runs every waiting job of `tool`, including files added while it runs. Resolves when none is
   * left; never rejects. Calling it again during a run returns the same promise.
   */
  startRun(tool: ToolId, runner: Runner, concurrency?: number): Promise<RunSummary>
  /** Stops one running job and puts it back to "waiting". It is not picked up again by this run. */
  cancelJob(id: string): void
  /** Stops the tool's whole run. Finished files stay finished. */
  cancelRun(tool: ToolId): void
  /** Puts the tool's finished and failed jobs back to "waiting" and releases their output. */
  resetJobs(tool: ToolId): void
}

/** `useRuns((s) => s.startedAt[tool])` is the Date.now() of the current run, or undefined. */
export interface RunsState {
  startedAt: Partial<Record<ToolId, number>>
}
