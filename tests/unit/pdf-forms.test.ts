import { describe, expect, test } from 'vitest'
import {
  checkNumbers,
  checkWatermark,
  partNames,
  pdfName,
  splitChoice,
  useNumberChoices,
  useSplitChoices,
  useWatermarkChoices,
  wholeNumber,
} from '../../src/features/pdf/forms/choices'

const split = useSplitChoices.getInitialState()
const numbers = useNumberChoices.getInitialState()
const mark = { ...useWatermarkChoices.getInitialState(), text: 'Draft' }

describe('typed numbers', () => {
  test('only whole numbers within the limits count', () => {
    expect(wholeNumber(' 12 ', 1, 20)).toBe(12)
    for (const text of ['', 'two', '1.5', '-1', '1e1', '0', '21'])
      expect(wholeNumber(text, 1, 20)).toBeNull()
  })
})

describe('splitting', () => {
  test('ranges, every few pages and every page', () => {
    expect(splitChoice({ ...split, ranges: '1-2, 3' }, 3)).toEqual({
      ok: true,
      mode: {
        by: 'ranges',
        ranges: [
          [1, 2],
          [3, 3],
        ],
      },
    })
    expect(splitChoice({ ...split, by: 'every', every: '2' }, 3)).toEqual({
      ok: true,
      mode: { by: 'every', pages: 2 },
    })
    expect(splitChoice({ ...split, by: 'each' }, 3)).toEqual({
      ok: true,
      mode: { by: 'every', pages: 1 },
    })
  })

  test('mistakes are explained', () => {
    expect(splitChoice({ ...split, ranges: '4' }, 3)).toEqual({
      ok: false,
      problem: 'This PDF has 3 pages.',
    })
    expect(splitChoice({ ...split, by: 'every', every: '0' }, 3)).toEqual({
      ok: false,
      problem: 'Type a whole number of pages, 1 or more.',
    })
  })

  test('each part is named after its pages, and no two alike', () => {
    expect(partNames('Tax.2026.pdf', ['1-3', '5', '5'])).toEqual([
      'Tax.2026-1-3.pdf',
      'Tax.2026-5.pdf',
      'Tax.2026-5 (2).pdf',
    ])
    expect(pdfName('photo.heic')).toBe('photo.pdf')
  })
})

describe('page numbers', () => {
  test('the choices become settings', () => {
    expect(checkNumbers(numbers).settings).toEqual({
      position: 'bottom-center',
      start: 1,
      fontSize: 12,
    })
  })

  test('a number that makes no sense is explained, not replaced', () => {
    const { settings, problems } = checkNumbers({ ...numbers, start: 'one', size: '500' })
    expect(settings).toBeUndefined()
    expect(problems.start).toBeDefined()
    expect(problems.size).toBeDefined()
  })
})

describe('watermark', () => {
  test('the choices become settings', () => {
    expect(checkWatermark(mark).settings).toEqual({
      text: 'Draft',
      opacity: 0.3,
      rotation: 45,
      fontSize: 48,
      ranges: null,
    })
  })

  test('nothing starts without text, or with characters that cannot be drawn', () => {
    expect(checkWatermark({ ...mark, text: '  ' }).settings).toBeUndefined()
    const { settings, problems } = checkWatermark({ ...mark, text: 'Draft 你' })
    expect(settings).toBeUndefined()
    expect(problems.text).toBe("These characters can't be used in a watermark: 你")
  })

  test('a range may reach past the end of a file, and must still make sense', () => {
    const ranged = { ...mark, pages: 'range' as const }
    expect(checkWatermark({ ...ranged, range: '2-900' }).settings?.ranges).toEqual([[2, 900]])
    expect(checkWatermark({ ...ranged, range: '3-1' }).settings).toBeUndefined()
    // Not looked at while all pages are marked.
    expect(checkWatermark({ ...mark, range: 'nonsense' }).settings).toBeDefined()
  })
})
