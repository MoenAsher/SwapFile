// Contract between the ffmpeg-backed pages (Video now, Audio later) and what runs their files.
import type { ReactNode } from 'react'
import type { ConvertSettings, EngineStatus } from '../../engines/ffmpeg/types'
import type { Runner } from '../../queue/contracts'
import type { Job, ToolId } from '../../queue/types'

/** The settings one file is converted with: its own if customised, otherwise the batch's. */
export type SettingsFor = (job: Job) => ConvertSettings

/** Exported from `media/engine.ts`. One engine for the whole app, shared by Video and Audio. */
export interface MediaEngineHooks {
  /**
   * For the page: loads the engine while the page is open, looks inside the tool's files as they
   * arrive (into `job.probe`), and releases the engine once nothing uses it.
   */
  useMediaEngine(tool: ToolId): EngineStatus
  /** Tray text: "Fast mode", "Slow mode", or undefined while there is nothing true to say. */
  trayText(status: EngineStatus): string | undefined
}

/**
 * Exported from `media/runner.ts`. `settingsFor` is read once per job, as the job starts. Probes
 * the file first if it hasn't been.
 */
export type MediaRunner = (settingsFor: SettingsFor) => Runner

/** Exported from `media/useMemoryGuard.tsx`. */
export type UseMemoryGuard = () => {
  /** Render this once in the page. */
  dialog: ReactNode
  /**
   * Resolves to true at once when every job fits, otherwise after the user picks "Try anyway".
   * Resolves to false when they cancel.
   */
  confirm: (jobs: Job[], settingsFor: SettingsFor) => Promise<boolean>
}
