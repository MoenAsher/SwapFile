import { describe, expect, it } from 'vitest'
import { overallProgress } from '../../src/components/overall'
import type { Job, JobStatus } from '../../src/queue/types'

const job = (status: JobStatus, startedAt?: number, progress: number | null = 0) =>
  ({ status, startedAt, progress }) as Job

describe('overallProgress', () => {
  it('is unknown until something has moved', () => {
    expect(overallProgress([job('converting', 100, null), job('waiting')], 100)).toBeNull()
  })

  it('counts finished files in full and running ones by their percentage', () => {
    const jobs = [job('done', 110), job('failed', 120), job('converting', 130, 40), job('waiting')]
    expect(overallProgress(jobs, 100)).toBe(60)
  })

  it('leaves out files finished before the run began', () => {
    expect(overallProgress([job('done', 50), job('done', 110), job('waiting')], 100)).toBe(50)
  })
})
