// Remembers what a video or audio batch was doing, so that a page the browser killed can say what
// was lost.
import type { Runner } from '../../queue/contracts'
import { useRuns } from '../../queue/scheduler'
import {
  setBatchAudio,
  setBatchVideo,
  type AudioChoices,
  type VideoChoices,
} from '../../queue/settings'
import { useQueue } from '../../queue/store'

/** The tools that run on ffmpeg. Each has an entry of its own, as their runs can overlap. */
const TOOLS = ['video', 'audio'] as const
/** Raise the number when the shape changes, or an old entry would be misread. */
const key = (tool: MediaTool) => `unfinished-2-${tool}`
/** What the version before audio wrote. */
const OLD_KEY = 'unfinished-video-1'
/** Held while a run is on, so that another tab can tell a live conversion from a dead one. */
const LOCK = 'converting-media'

type MediaTool = (typeof TOOLS)[number]

/** Which page a run belongs to, and the batch's settings when it started. */
export type RunDetails =
  { tool: 'video'; batch: VideoChoices } | { tool: 'audio'; batch: AudioChoices }

export interface UnfinishedFile {
  name: string
  size: number
  /** Its own settings, if it was customised. */
  settings?: Record<string, unknown>
}

export type Unfinished = RunDetails & {
  files: UnfinishedFile[]
  /** Files already converted, whose results went with the page. */
  done: number
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function write(entry: Unfinished) {
  try {
    localStorage.setItem(key(entry.tool), JSON.stringify(entry))
  } catch {
    // Blocked or full storage: the batch still converts, but can't be recovered.
  }
}

export function clearUnfinished(tool: MediaTool) {
  try {
    localStorage.removeItem(key(tool))
  } catch {
    // Nothing was written either.
  }
}

/** One tool's entry, or null when there is nothing that makes sense. */
function readEntry(tool: MediaTool): Unfinished | null {
  try {
    const entry = JSON.parse(localStorage.getItem(key(tool)) ?? 'null') as Unfinished | null
    const { files, batch } = entry ?? {}
    if (entry?.tool !== tool || !Array.isArray(files) || !files.length) return null
    if (typeof batch?.preset !== 'string') return null
    return files.every((f) => typeof f?.name === 'string') ? entry : null
  } catch {
    return null
  }
}

/** What a conversion left behind, or null. After one is dealt with, this gives the next. */
export function readUnfinished(): Unfinished | null {
  try {
    localStorage.removeItem(OLD_KEY)
  } catch {
    // Blocked storage has nothing to drop.
  }
  return readEntry('video') ?? readEntry('audio')
}

/** Holds the lock until the returned function is called. */
function holdLock(): () => void {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  // Older browsers have no locks. There, a second tab may ask about a batch that is still running.
  navigator.locks?.request(LOCK, { mode: 'shared' }, () => held).catch(() => {})
  return release
}

/** Everything stored, to tell whether another tab has changed it. */
const stored = () => TOOLS.map((tool) => localStorage.getItem(key(tool))).join('\n')

/**
 * Whether the entry just read belongs to another tab that is converting right now. That tab holds
 * the lock, or has just let go of it and changed the entry.
 */
export async function convertingElsewhere(): Promise<boolean> {
  if (!navigator.locks) return false
  const free = () => navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => lock !== null)
  try {
    const before = stored()
    if (!(await free())) {
      // The page that was here before may not have let go of it yet.
      await pause(1000)
      if (!(await free())) return true
    }
    return stored() !== before
  } catch {
    return false
  }
}

/**
 * A page that is closing fails its job first. Holding the failure back for this long keeps that page
 * from clearing the entry, or starting the next file and writing over it.
 */
const CLOSING_MS = 1000

/** What this run still has to do. */
function remaining(run: RunDetails): Unfinished {
  const jobs = useQueue.getState().jobs.filter((j) => j.tool === run.tool)
  const unfinished = jobs.filter((j) => j.status !== 'done' && j.status !== 'failed')
  return {
    ...run,
    files: unfinished.map(({ file, settings }) => ({
      name: file.name,
      size: file.size,
      settings,
    })),
    done: jobs.filter((j) => j.status === 'done').length,
  }
}

/**
 * Keeps the entry true from the moment the run starts until it ends or is stopped: also between two
 * files, while it waits behind the other tool's run, and when files are added or removed.
 */
function follow(run: RunDetails) {
  const seen = { started: false }
  let release: (() => void) | undefined
  let stopWatching: (() => void) | undefined
  let latest = ''
  const update = () => {
    const entry = remaining(run)
    const text = JSON.stringify(entry)
    // Progress changes the queue many times a second, but not what is left to do.
    if (text !== latest) write(entry)
    latest = text
  }
  const stop = useRuns.subscribe(({ startedAt }, before) => {
    const was = before.startedAt[run.tool] !== undefined
    const is = startedAt[run.tool] !== undefined
    if (!was && is) {
      seen.started = true
      release = holdLock()
      update()
      stopWatching = useQueue.subscribe(update)
    } else if (was && !is) {
      stopWatching?.()
      clearUnfinished(run.tool)
      release?.()
      stop()
    }
  })
  return seen
}

/** Keeps an entry for as long as the run, or a job started without one, is on. */
export function withRecovery(runner: Runner, run: RunDetails): Runner {
  const seen = follow(run)
  return async (job, context) => {
    const alone = !seen.started
    const release = alone ? holdLock() : undefined
    if (alone) write(remaining(run))
    try {
      return await runner(job, context)
    } catch (error) {
      if (!context.signal.aborted) await pause(CLOSING_MS)
      throw error
    } finally {
      if (alone) clearUnfinished(run.tool)
      release?.()
    }
  }
}

/** Puts the batch's settings back. */
export function restoreSettings(unfinished: Unfinished) {
  if (unfinished.tool === 'video') setBatchVideo(unfinished.batch)
  else setBatchAudio(unfinished.batch)
}

/** Gives each of these files the settings it had of its own, matched by name and size. */
export function restoreCustomSettings({ tool, files }: Unfinished, added: File[]) {
  const { jobs, updateJob } = useQueue.getState()
  for (const job of jobs) {
    if (job.tool !== tool || !added.includes(job.file)) continue
    const settings = files.find(
      (f) => f.name === job.file.name && f.size === job.file.size,
    )?.settings
    if (settings) updateJob(job.id, { settings })
  }
}
