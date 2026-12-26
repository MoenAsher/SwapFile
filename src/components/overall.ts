import type { Job } from '../queue/types'

/**
 * How far the current run has got, 0 to 100. Files finished before it began don't count.
 * Null until there is something to show, so the bar can look busy instead of empty.
 */
export function overallProgress(jobs: Job[], runStartedAt: number): number | null {
  let total = 0
  let sum = 0
  for (const { status, startedAt, progress } of jobs) {
    const finished = status === 'done' || status === 'failed'
    if (finished && (startedAt ?? 0) < runStartedAt) continue
    total++
    sum += finished ? 100 : status === 'converting' ? (progress ?? 0) : 0
  }
  return sum ? sum / total : null
}
