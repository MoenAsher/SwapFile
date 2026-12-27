// PDFs added on Home wait in the hub until a tool is picked.
import { useQueue } from '../../queue/store'
import type { PdfToolId } from '../../queue/types'
import { TOOLS } from '../tools'
import { clearTask, useTasks } from './task'

/** These work on one PDF at a time, so the others keep waiting. */
const SINGLE: PdfToolId[] = ['pdf/split', 'pdf/organize']

/** For a tool picked in the hub: the waiting PDF takes the place of the last one. */
export function makeRoom(tool: PdfToolId) {
  const { jobs, clearTool } = useQueue.getState()
  if (!SINGLE.includes(tool) || !jobs.some((j) => j.tool === 'pdf')) return
  if (useTasks.getState()[tool]?.status === 'running') return
  clearTask(tool)
  clearTool(tool)
}

/** Moves the waiting PDFs into the tool, unless it is busy. An older result no longer fits. */
export function claimWaiting(tool: PdfToolId) {
  const { jobs, claimFromHub, updateJob } = useQueue.getState()
  const waiting = jobs.filter((j) => j.tool === 'pdf' && TOOLS[tool].kinds.includes(j.kind))
  if (!waiting.length || useTasks.getState()[tool]?.status === 'running') return
  if (!SINGLE.includes(tool)) {
    clearTask(tool)
    claimFromHub(tool)
  } else if (!jobs.some((j) => j.tool === tool)) {
    clearTask(tool)
    updateJob(waiting[0]!.id, { tool })
  }
}

/** Says how many PDFs a tool for one PDF has left behind. */
export function StillWaiting() {
  const count = useQueue((s) => s.jobs).filter((j) => j.tool === 'pdf').length
  if (!count) return null
  return (
    <p>{count === 1 ? '1 other PDF is' : `${count} other PDFs are`} still waiting in PDF tools.</p>
  )
}
