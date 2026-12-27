import { create } from 'zustand'
import { detectFile, type Detected } from '../lib/detect'
import type { Job, ToolId } from './types'
import { TOOLS } from '../features/tools'

export interface AddResult {
  added: number
  rejected: string[]
}

interface QueueState {
  jobs: Job[]
  /**
   * Files sent from Home to a tool in the middle of a run. They wait for the tool's page, which may
   * have to ask about them before the run can take them.
   */
  held: Partial<Record<ToolId, File[]>>
  hold: (tool: ToolId, files: File[]) => void
  takeHeld: (tool: ToolId) => File[]
  /** Adds files the tool can take and reports the names of those it can't. */
  addFiles: (tool: ToolId, files: File[]) => Promise<AddResult>
  addDetected: (tool: ToolId, items: { file: File; detected: Detected }[]) => AddResult
  /** Moves files waiting in the PDF hub into the PDF tool that was opened. */
  claimFromHub: (tool: ToolId) => void
  updateJob: (id: string, patch: Partial<Omit<Job, 'id'>>) => void
  /** Puts the tool's files in this order. Ids it doesn't name go last. */
  reorderJobs: (tool: ToolId, ids: string[]) => void
  removeJob: (id: string) => void
  clearTool: (tool: ToolId) => void
}

function release(job: Job) {
  if (job.output) URL.revokeObjectURL(job.output.url)
}

export const useQueue = create<QueueState>()((set, get) => ({
  jobs: [],
  held: {},

  hold(tool, files) {
    set((s) => ({ held: { ...s.held, [tool]: [...(s.held[tool] ?? []), ...files] } }))
  },

  takeHeld(tool) {
    const files = get().held[tool] ?? []
    if (files.length) set((s) => ({ held: { ...s.held, [tool]: undefined } }))
    return files
  },

  async addFiles(tool, files) {
    const items = await Promise.all(
      files.map(async (file) => ({ file, detected: await detectFile(file) })),
    )
    return get().addDetected(tool, items)
  },

  addDetected(tool, items) {
    const jobs: Job[] = []
    const rejected: string[] = []
    for (const { file, detected } of items) {
      const { kind, format } = detected
      if (kind === 'unknown' || !TOOLS[tool].kinds.includes(kind)) {
        rejected.push(file.name)
        continue
      }
      jobs.push({
        id: crypto.randomUUID(),
        tool,
        file,
        kind,
        format,
        status: 'waiting',
        progress: 0,
      })
    }
    set((s) => ({ jobs: [...s.jobs, ...jobs] }))
    return { added: jobs.length, rejected }
  },

  claimFromHub(tool) {
    const { kinds } = TOOLS[tool]
    const claims = (j: Job) => j.tool === 'pdf' && kinds.includes(j.kind)
    if (!get().jobs.some(claims)) return
    set((s) => ({ jobs: s.jobs.map((j) => (claims(j) ? { ...j, tool } : j)) }))
  },

  updateJob(id, patch) {
    set((s) => ({
      jobs: s.jobs.map((j) => {
        if (j.id !== id) return j
        if ('output' in patch && patch.output !== j.output) release(j)
        return { ...j, ...patch }
      }),
    }))
  },

  reorderJobs(tool, ids) {
    const place = (job: Job) => (ids.includes(job.id) ? ids.indexOf(job.id) : ids.length)
    set((s) => {
      const sorted = s.jobs.filter((j) => j.tool === tool).sort((a, b) => place(a) - place(b))
      return { jobs: s.jobs.map((j) => (j.tool === tool ? sorted.shift()! : j)) }
    })
  },

  removeJob(id) {
    get()
      .jobs.filter((j) => j.id === id)
      .forEach(release)
    set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) }))
  },

  clearTool(tool) {
    get()
      .jobs.filter((j) => j.tool === tool)
      .forEach(release)
    set((s) => ({ jobs: s.jobs.filter((j) => j.tool !== tool) }))
  },
}))
