import { detectFile, type Detected } from '../lib/detect'
import { rejectedMessage } from '../lib/messages'
import { useRuns } from '../queue/scheduler'
import { useQueue } from '../queue/store'
import { MAIN_TOOLS, TOOL_FOR_KIND, TOOLS } from './tools'

type MainTool = (typeof MAIN_TOOLS)[number]

/**
 * Adds files of any kind to the tools they belong to, as Home and shares do. Gives the page to
 * open, if any file could be used, and what to say there.
 */
export async function takeIn(files: File[]): Promise<{ path?: string; notice: string }> {
  const groups = new Map<MainTool, { file: File; detected: Detected }[]>()
  const rejected: string[] = []
  const items = await Promise.all(
    files.map(async (file) => ({ file, detected: await detectFile(file) })),
  )
  for (const item of items) {
    const { kind } = item.detected
    if (kind === 'unknown') {
      rejected.push(item.file.name)
      continue
    }
    const tool = TOOL_FOR_KIND[kind]
    groups.set(tool, [...(groups.get(tool) ?? []), item])
  }

  const notes = rejected.length ? [rejectedMessage(rejected)] : []
  const [main, ...others] = [...groups].sort((a, b) => b[1].length - a[1].length)
  if (!main) return { notice: notes.join(' ') }
  const { addDetected, hold } = useQueue.getState()
  for (const [tool, group] of groups) {
    // A run would start these unasked, so the tool's page checks their size first.
    const midRun =
      (tool === 'video' || tool === 'audio') && useRuns.getState().startedAt[tool] !== undefined
    if (midRun)
      hold(
        tool,
        group.map(({ file }) => file),
      )
    else addDetected(tool, group)
  }
  for (const [tool, group] of others) {
    const count = group.length === 1 ? '1 file is' : `${group.length} files are`
    notes.push(`${count} waiting in ${TOOLS[tool].label}.`)
  }
  return { path: TOOLS[main[0]].path, notice: notes.join(' ') }
}
