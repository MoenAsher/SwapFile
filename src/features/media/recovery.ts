// Remembers what a video batch was doing, so that a page the browser killed can say what was lost.
import type { Runner } from '../../queue/contracts'
import { setBatchVideo, type VideoChoices } from '../../queue/settings'
import { useQueue } from '../../queue/store'

/** Raise the number when the shape changes, or an old entry would be misread. */
const KEY = 'unfinished-video-1'
/** Held while a job runs, so that another tab can tell a live conversion from a dead one. */
const LOCK = 'converting-video'

export interface UnfinishedFile {
  name: string
  size: number
  /** Its own settings, if it was customised. */
  settings?: VideoChoices
}

export interface Unfinished {
  files: UnfinishedFile[]
  /** The batch's settings when the run started. */
  batch: VideoChoices
  /** Files already converted, whose results went with the page. */
  done: number
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function write(entry: Unfinished) {
  try {
    localStorage.setItem(KEY, JSON.stringify(entry))
  } catch {
    // Blocked or full storage: the batch still converts, but can't be recovered.
  }
}

export function clearUnfinished() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Nothing was written either.
  }
}

/** What a conversion left behind, or null when there is nothing that makes sense. */
export function readUnfinished(): Unfinished | null {
  try {
    const entry = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Unfinished | null
    const { files, batch } = entry ?? {}
    if (!Array.isArray(files) || !files.length || typeof batch?.preset !== 'string') return null
    return files.every((f) => typeof f?.name === 'string') ? entry : null
  } catch {
    return null
  }
}

/** Holds the lock until the returned function is called. */
function holdLock(): () => void {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  // Older browsers have no locks. There, a second tab may ask about a batch that is still running.
  navigator.locks?.request(LOCK, { mode: 'shared' }, () => held).catch(() => {})
  return release
}

/**
 * Whether the entry just read belongs to another tab that is converting right now. That tab holds
 * the lock, except between two files, when it changes the entry instead.
 */
export async function convertingElsewhere(): Promise<boolean> {
  if (!navigator.locks) return false
  const free = () => navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => lock !== null)
  try {
    const before = localStorage.getItem(KEY)
    if (!(await free())) {
      // The page that was here before may not have let go of it yet.
      await pause(1000)
      if (!(await free())) return true
    }
    return localStorage.getItem(KEY) !== before
  } catch {
    return false
  }
}

/**
 * A page that is closing fails its job first. Holding the failure back for this long keeps that page
 * from clearing the entry, or starting the next file and writing over it.
 */
const CLOSING_MS = 1000

/** Keeps an entry for as long as each job runs. It is cleared when the job ends in any way. */
export function withRecovery(runner: Runner, batch: VideoChoices): Runner {
  return async (job, context) => {
    const jobs = useQueue.getState().jobs.filter((j) => j.tool === job.tool)
    const unfinished = jobs.filter((j) => j.status !== 'done' && j.status !== 'failed')
    write({
      files: unfinished.map(({ file, settings }) => ({
        name: file.name,
        size: file.size,
        settings: settings as VideoChoices | undefined,
      })),
      batch,
      done: jobs.filter((j) => j.status === 'done').length,
    })
    const release = holdLock()
    try {
      return await runner(job, context)
    } catch (error) {
      if (!context.signal.aborted) await pause(CLOSING_MS)
      throw error
    } finally {
      clearUnfinished()
      release()
    }
  }
}

/** Puts the batch's settings back. */
export function restoreSettings({ batch }: Unfinished) {
  setBatchVideo(batch)
}

/** Gives each of these files the settings it had of its own, matched by name and size. */
export function restoreCustomSettings({ files }: Unfinished, added: File[]) {
  const { jobs, updateJob } = useQueue.getState()
  for (const job of jobs) {
    if (job.tool !== 'video' || !added.includes(job.file)) continue
    const settings = files.find(
      (f) => f.name === job.file.name && f.size === job.file.size,
    )?.settings
    if (settings) updateJob(job.id, { settings })
  }
}
