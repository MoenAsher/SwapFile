// What the user has chosen on the PDF pages, as typed, and what it amounts to.
import { create } from 'zustand'
import {
  DEFAULT_FROM_IMAGES,
  DEFAULT_PAGE_NUMBERS,
  DEFAULT_WATERMARK,
  type FromImagesSettings,
  type NumberPosition,
  type PageNumberSettings,
  type SplitMode,
  type WatermarkSettings,
} from '../../../engines/pdf/types'
import { oneLine, unsupportedCharacters } from '../../../engines/pdf/operations/text'
import { outputName, splitName } from '../../../lib/filenames'
import { parsePageRanges } from '../../../lib/pageRanges'

export interface SplitChoices {
  by: 'ranges' | 'every' | 'each'
  ranges: string
  every: string
}

export interface NumberChoices {
  position: NumberPosition
  start: string
  size: string
}

export interface WatermarkChoices {
  text: string
  /** Percent. */
  opacity: number
  rotation: number
  size: string
  pages: 'all' | 'range'
  range: string
}

// Kept outside the pages, so that a result and its settings are both there on coming back.
export const useSplitChoices = create<SplitChoices>()(() => ({
  by: 'ranges',
  ranges: '',
  every: '2',
}))
export const useImageChoices = create<FromImagesSettings>()(() => DEFAULT_FROM_IMAGES)
export const useNumberChoices = create<NumberChoices>()(() => ({
  position: DEFAULT_PAGE_NUMBERS.position,
  start: String(DEFAULT_PAGE_NUMBERS.start),
  size: String(DEFAULT_PAGE_NUMBERS.fontSize),
}))
export const useWatermarkChoices = create<WatermarkChoices>()(() => ({
  text: DEFAULT_WATERMARK.text,
  opacity: Math.round(DEFAULT_WATERMARK.opacity * 100),
  rotation: DEFAULT_WATERMARK.rotation,
  size: String(DEFAULT_WATERMARK.fontSize),
  pages: 'all',
  range: '',
}))

/** A typed whole number within the limits, or null. */
export function wholeNumber(text: string, min: number, max: number): number | null {
  if (!/^\s*\d+\s*$/.test(text)) return null
  const value = Number(text)
  return value >= min && value <= max ? value : null
}

export type SplitChoice = { ok: true; mode: SplitMode } | { ok: false; problem: string }

export function splitChoice({ by, ranges, every }: SplitChoices, pageCount: number): SplitChoice {
  if (by === 'each') return { ok: true, mode: { by: 'every', pages: 1 } }
  if (by === 'every') {
    const pages = wholeNumber(every, 1, Number.MAX_SAFE_INTEGER)
    return pages === null
      ? { ok: false, problem: 'Type a whole number of pages, 1 or more.' }
      : { ok: true, mode: { by: 'every', pages } }
  }
  const parsed = parsePageRanges(ranges, pageCount)
  return parsed.ok ? { ok: true, mode: { by: 'ranges', ranges: parsed.ranges } } : parsed
}

export function checkNumbers({ position, start, size }: NumberChoices) {
  const first = wholeNumber(start, 0, 999999)
  const fontSize = wholeNumber(size, 6, 72)
  const problems = {
    start: first === null ? 'Type a whole number from 0 to 999999.' : undefined,
    size: fontSize === null ? 'Type a size from 6 to 72 points.' : undefined,
  }
  const settings: PageNumberSettings | undefined =
    first === null || fontSize === null ? undefined : { position, start: first, fontSize }
  return { problems, settings }
}

export function checkWatermark({ text, opacity, rotation, size, pages, range }: WatermarkChoices) {
  const unsupported = unsupportedCharacters(text)
  const fontSize = wholeNumber(size, 6, 200)
  // A range past the end of a file marks the pages it has, so there is no last page here.
  const parsed = pages === 'range' ? parsePageRanges(range, Infinity) : undefined
  const problems = {
    text: unsupported.length
      ? `These characters can't be used in a watermark: ${unsupported.join(' ')}`
      : oneLine(text).trim()
        ? undefined
        : 'Type the watermark text.',
    size: fontSize === null ? 'Type a size from 6 to 200 points.' : undefined,
    range: parsed && !parsed.ok ? parsed.problem : undefined,
  }
  const settings: WatermarkSettings | undefined =
    problems.text || problems.range || fontSize === null
      ? undefined
      : {
          text,
          opacity: opacity / 100,
          rotation,
          fontSize,
          ranges: parsed?.ok ? parsed.ranges : null,
        }
  return { problems, settings }
}

/** The file's name without its extension, with something added, as a PDF. */
export const pdfName = (file: string, added = '') => `${splitName(file).base}${added}.pdf`

/** `<name>-1-3.pdf` for each part, and " (2)" when a range was asked for twice. */
export function partNames(file: string, labels: string[]): string[] {
  const names: string[] = []
  for (const label of labels) names.push(outputName(pdfName(file, `-${label}`), 'pdf', names))
  return names
}
