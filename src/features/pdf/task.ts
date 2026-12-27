// Work that isn't one file in, one file out: merging, splitting, pictures into one PDF, organizing.
import { create } from 'zustand'
import { showToast } from '../../components/toasts'
import type { PdfRunOptions } from '../../engines/pdf/types'
import { ConversionError, UNREADABLE } from '../../lib/errors'
import { countFiles } from '../../lib/messages'
import { warnOnUnload } from '../../lib/unload'
import { holdWakeLock } from '../../lib/wakelock'
import type { NamedBlob } from '../../lib/zip'
import type { PdfToolId } from '../../queue/types'
import { holdPdfEngines } from './engine'

export interface TaskResult {
  /** Names must differ from each other. */
  outputs: NamedBlob[]
  note?: string
}

export interface Task {
  status: 'running' | 'done' | 'failed'
  startedAt: number
  /** 0 to 100, or null before the first report. */
  progress: number | null
  outputs: NamedBlob[]
  note?: string
  error?: { message: string; log: string }
}

/** Each tool's latest task. It outlives the page, as a batch does. */
export const useTasks = create<Partial<Record<PdfToolId, Task>>>()(() => ({}))

const running = new Map<PdfToolId, AbortController>()

/** Starts the tool's task, unless one is already on. */
export async function startTask(
  tool: PdfToolId,
  work: (options: PdfRunOptions) => Promise<TaskResult>,
): Promise<void> {
  if (running.has(tool)) return
  const controller = new AbortController()
  running.set(tool, controller)
  const { signal } = controller
  const task: Task = { status: 'running', startedAt: Date.now(), progress: null, outputs: [] }
  const update = (patch: Partial<Task>) => {
    const now = useTasks.getState()[tool]
    if (!signal.aborted && now) useTasks.setState({ [tool]: { ...now, ...patch } })
  }
  useTasks.setState({ [tool]: task })
  const releases = [holdPdfEngines(), holdWakeLock(), warnOnUnload()]
  try {
    const { outputs, note } = await work({
      signal,
      onProgress: (percent) => update({ progress: Math.min(99, Math.max(0, percent)) }),
    })
    if (signal.aborted) return
    update({ status: 'done', progress: 100, outputs, note })
    const body = `${countFiles(outputs.length)} ready.`
    showToast({ tone: 'info', title: 'Conversion complete', body })
  } catch (error) {
    // Its own words are on the page, so no toast.
    update({
      status: 'failed',
      error:
        error instanceof ConversionError
          ? { message: error.message, log: error.log }
          : { message: UNREADABLE, log: String(error) },
    })
  } finally {
    if (running.get(tool) === controller) running.delete(tool)
    releases.forEach((release) => release())
  }
}

/** Stops the tool's task if one is on, and drops its results. */
export function clearTask(tool: PdfToolId) {
  running.get(tool)?.abort()
  running.delete(tool)
  if (useTasks.getState()[tool]) useTasks.setState({ [tool]: undefined })
}

/** The part of `combine` on ToolPage that every such tool shares. */
export function useTask(tool: PdfToolId) {
  const task = useTasks((s) => s[tool])
  const running = task?.status === 'running'
  return {
    running,
    progress: task?.progress ?? null,
    startedAt: running ? task.startedAt : undefined,
    clear: () => clearTask(tool),
  }
}
