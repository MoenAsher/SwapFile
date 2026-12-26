import { create } from 'zustand'
import {
  DEFAULT_IMAGE_SETTINGS,
  type ImageFormat,
  type ImageSettings,
} from '../engines/image/types'
import { TOOLS } from '../features/tools'
import type { ToolId } from './types'

export const SIZES = ['original', '4096', '2048', '1080', 'custom'] as const

/** The picture choices as the controls hold them. */
export interface PictureChoices {
  quality: number
  size: (typeof SIZES)[number]
  /** Typed by hand, so it may be empty or nonsense. */
  customEdge: string
  background: string
  keepMetadata: boolean
}

interface SettingsState {
  /** Chosen output format per tool; a tool's first output is its default. */
  formats: Partial<Record<ToolId, string>>
  setFormat: (tool: ToolId, format: string) => void
  pictures: PictureChoices
  setPictures: (patch: Partial<PictureChoices>) => void
}

export const useSettings = create<SettingsState>()((set) => ({
  formats: {},
  setFormat: (tool, format) => set((s) => ({ formats: { ...s.formats, [tool]: format } })),
  pictures: {
    quality: DEFAULT_IMAGE_SETTINGS.quality,
    size: 'original',
    customEdge: '',
    background: DEFAULT_IMAGE_SETTINGS.background,
    keepMetadata: DEFAULT_IMAGE_SETTINGS.keepMetadata,
  },
  setPictures: (patch) => set((s) => ({ pictures: { ...s.pictures, ...patch } })),
}))

export function useFormat(tool: ToolId): string | undefined {
  return useSettings((s) => s.formats[tool]) ?? TOOLS[tool].outputs[0]
}

/** A custom size that isn't a positive whole number keeps the original size. */
export function maxEdge({ size, customEdge }: PictureChoices): number | null {
  if (size === 'original') return null
  const edge = Number(size === 'custom' ? customEdge : size)
  return Number.isInteger(edge) && edge > 0 ? edge : null
}

export function imageSettings(format: string, choices: PictureChoices): ImageSettings {
  return {
    format: format.toLowerCase() as ImageFormat,
    quality: choices.quality,
    maxEdge: maxEdge(choices),
    background: choices.background,
    keepMetadata: choices.keepMetadata,
  }
}
