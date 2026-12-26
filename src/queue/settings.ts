import { create } from 'zustand'
import { TOOLS } from '../features/tools'
import type { ToolId } from './types'

interface SettingsState {
  /** Chosen output format per tool; a tool's first output is its default. */
  formats: Partial<Record<ToolId, string>>
  setFormat: (tool: ToolId, format: string) => void
}

export const useSettings = create<SettingsState>()((set) => ({
  formats: {},
  setFormat: (tool, format) => set((s) => ({ formats: { ...s.formats, [tool]: format } })),
}))

export function useFormat(tool: ToolId): string | undefined {
  return useSettings((s) => s.formats[tool]) ?? TOOLS[tool].outputs[0]
}
