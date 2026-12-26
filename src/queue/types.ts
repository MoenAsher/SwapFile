import type { ProbeResult } from '../engines/ffmpeg/types'
import type { FileKind } from '../lib/detect'

export type PdfToolId =
  | 'pdf/merge'
  | 'pdf/split'
  | 'pdf/organize'
  | 'pdf/from-images'
  | 'pdf/to-images'
  | 'pdf/compress'
  | 'pdf/number'
  | 'pdf/watermark'

/** `pdf` is the hub: files wait there until a specific PDF tool claims them. */
export type ToolId = 'video' | 'pictures' | 'audio' | 'pdf' | PdfToolId

export type JobStatus = 'waiting' | 'preparing' | 'converting' | 'done' | 'failed'

export interface Job {
  id: string
  tool: ToolId
  file: File
  kind: FileKind
  format: string
  /** Per-file overrides ("Customise this file"). Batch settings apply when absent. */
  settings?: Record<string, unknown>
  /** What is inside a video or audio file, once the engine has looked. */
  probe?: ProbeResult
  status: JobStatus
  /** 0 to 100, or null while the engine can't say. */
  progress: number | null
  startedAt?: number
  /** One plain sentence about the result, from the engine. */
  note?: string
  output?: { blob: Blob; name: string; url: string }
  error?: { message: string; log: string }
}
