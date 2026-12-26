import { runToast } from '../lib/messages'
import type { Runner } from '../queue/contracts'
import { cancelRun, startRun } from '../queue/scheduler'
import type { ToolId } from '../queue/types'
import { showToast } from './toasts'

/** The latest run of each tool that may still announce itself. */
const current = new Map<ToolId, object>()

/** Runs the waiting files and says how it went, even if the page has been left meanwhile. */
export async function run(tool: ToolId, runner: Runner, concurrency?: number) {
  const token = {}
  current.set(tool, token)
  const summary = await startRun(tool, runner, concurrency)
  if (current.get(tool) !== token) return
  const toast = runToast(summary)
  if (toast) showToast(toast)
}

/** Keeps the tool's run from announcing itself: the user has stopped it. */
export function silence(tool: ToolId) {
  current.delete(tool)
}

export function stop(tool: ToolId) {
  silence(tool)
  cancelRun(tool)
}
