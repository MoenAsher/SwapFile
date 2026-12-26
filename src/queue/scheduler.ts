import { create } from 'zustand'
import type { RunsState, Scheduler } from './contracts'

export const useRuns = create<RunsState>()(() => ({ startedAt: {} }))

const notBuilt = () => {
  throw new Error('Not built yet')
}
export const startRun: Scheduler['startRun'] = notBuilt
export const cancelJob: Scheduler['cancelJob'] = notBuilt
export const cancelRun: Scheduler['cancelRun'] = notBuilt
export const resetJobs: Scheduler['resetJobs'] = notBuilt
