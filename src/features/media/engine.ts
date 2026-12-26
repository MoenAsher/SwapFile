import { useEffect } from 'react'
import { create } from 'zustand'
import type { EngineStatus, FfmpegEngine, ProbeResult } from '../../engines/ffmpeg/types'
import { ConversionError } from '../../lib/errors'
import { useRuns } from '../../queue/scheduler'
import { useQueue } from '../../queue/store'
import type { Job, ToolId } from '../../queue/types'
import type { MediaEngineHooks } from './contracts'

// The loader's words, repeated here so that nothing of the engine is imported up front.
const NOT_LOADED = "The video engine couldn't be downloaded. Check your connection and try again."

const useStatus = create<{ status: EngineStatus }>()(() => ({ status: { state: 'idle' } }))
const publish = (status: EngineStatus) => useStatus.setState({ status })

let engine: Promise<FfmpegEngine> | undefined
let current: FfmpegEngine | undefined
let openTool: ToolId | undefined

/** One engine for the whole app, downloaded the first time it is asked for. */
export function loadEngine(): Promise<FfmpegEngine> {
  if (engine) return engine
  const loading: Promise<FfmpegEngine> = import('../../engines/ffmpeg/client').then(
    (m) => {
      const created = m.createFfmpegEngine()
      // Released while it was downloading: the release disposes of it.
      if (engine !== loading) return created
      current = created
      created.subscribe((status) => {
        if (engine !== loading) return
        publish(status)
        if (status.state === 'ready') void probeWaiting()
      })
      publish(created.status())
      return created
    },
    (error: unknown) => {
      // So that the next try downloads it again.
      if (engine === loading) {
        engine = undefined
        publish({ state: 'failed', message: NOT_LOADED, log: String(error) })
      }
      throw new ConversionError(NOT_LOADED, String(error))
    },
  )
  engine = loading
  return loading
}

/** As far as is known: until a file has been opened, inputs are expected to be mounted. */
export const mountsInputs = (): boolean => current?.mountsInputs() ?? true

/** Stops the engine once the page is closed and no run is still using it. */
function releaseIfUnused() {
  const { video, audio } = useRuns.getState().startedAt
  if (!engine || openTool || video !== undefined || audio !== undefined) return
  engine.then(
    (e) => e.dispose(),
    () => {},
  )
  engine = undefined
  current = undefined
  publish({ state: 'idle' })
}

// For a run that ends while the user is elsewhere.
useRuns.subscribe(releaseIfUnused)

/** Rejects as soon as `signal` aborts, whatever the work is still doing. */
export function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('The conversion was cancelled.', 'AbortError'))
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/** Files that couldn't be looked into. Converting them says why. */
const unreadable = new WeakSet<File>()
let probing: { id: string; controller: AbortController; result: Promise<ProbeResult> } | undefined
let looking = false

function probeAndKeep(e: FfmpegEngine, job: Job, signal: AbortSignal): Promise<ProbeResult> {
  return e.probe(job.file, signal).then((probe) => {
    useQueue.getState().updateJob(job.id, { probe })
    return probe
  })
}

/** What is inside the job's file, joining the probe already on its way if there is one. */
export function probeFor(e: FfmpegEngine, job: Job, signal: AbortSignal): Promise<ProbeResult> {
  const known = useQueue.getState().jobs.find((j) => j.id === job.id)?.probe
  if (known) return Promise.resolve(known)
  if (probing?.id === job.id) return abortable(probing.result, signal)
  return probeAndKeep(e, job, signal)
}

const nextToProbe = () =>
  openTool &&
  useQueue
    .getState()
    .jobs.find(
      (j) => j.tool === openTool && j.status === 'waiting' && !j.probe && !unreadable.has(j.file),
    )

/** Looks into the open page's files, one at a time. */
async function probeWaiting() {
  // After a failed download, only a visit or Convert tries again.
  if (looking || useStatus.getState().status.state === 'failed') return
  looking = true
  try {
    while (nextToProbe()) {
      const e = await loadEngine()
      // The list may have changed during the download.
      const job = nextToProbe()
      if (!job) break
      const controller = new AbortController()
      const result = probeAndKeep(e, job, controller.signal)
      probing = { id: job.id, controller, result }
      try {
        await result
      } catch (error) {
        // Removed, or the engine was released.
        if ((error as Error).name === 'AbortError') continue
        // The engine's fault, not the file's.
        if (e.status().state === 'failed') break
        unreadable.add(job.file)
      } finally {
        probing = undefined
      }
    }
  } catch {
    // The engine didn't download. The status says so.
  } finally {
    looking = false
  }
}

useQueue.subscribe(({ jobs }) => {
  if (probing && !jobs.some((j) => j.id === probing?.id)) probing.controller.abort()
  void probeWaiting()
})

export const useMediaEngine: MediaEngineHooks['useMediaEngine'] = (tool) => {
  useEffect(() => {
    openTool = tool
    // A failure shows in the status.
    loadEngine()
      .then((e) => e.load())
      .then(probeWaiting)
      .catch(() => {})
    return () => {
      openTool = undefined
      releaseIfUnused()
    }
  }, [tool])

  return useStatus((s) => s.status)
}

export const trayText: MediaEngineHooks['trayText'] = (status) => {
  if (status.state !== 'ready') return undefined
  return status.mode === 'mt' ? 'Fast mode' : 'Slow mode'
}
