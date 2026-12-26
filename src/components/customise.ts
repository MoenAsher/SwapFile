import { useQueue } from '../queue/store'
import type { Job } from '../queue/types'

/**
 * Gives a file settings of its own, or takes them away. A finished or failed file goes back to
 * waiting, since its result no longer matches. A file that is converting is left alone.
 */
export function applySettings(job: Job, settings: Record<string, unknown> | undefined) {
  if (job.status === 'preparing' || job.status === 'converting') return
  useQueue.getState().updateJob(job.id, {
    settings,
    status: 'waiting',
    progress: 0,
    startedAt: undefined,
    note: undefined,
    error: undefined,
    output: undefined,
  })
}
