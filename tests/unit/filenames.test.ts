import { describe, expect, it } from 'vitest'
import { formatBytes, middleSplit, outputName, splitName } from '../../src/lib/filenames'

describe('outputName', () => {
  it('swaps the extension', () => {
    expect(outputName('00001.MTS', 'mp4')).toBe('00001.mp4')
    expect(outputName('my.holiday.clip.mov', 'mp4')).toBe('my.holiday.clip.mp4')
  })
  it('numbers collisions, ignoring case', () => {
    expect(outputName('a.MTS', 'mp4', ['A.MP4'])).toBe('a (2).mp4')
    expect(outputName('a.MTS', 'mp4', ['a.mp4', 'a (2).mp4'])).toBe('a (3).mp4')
  })
  it('copes with no extension and dotfiles', () => {
    expect(outputName('clip', 'mp4')).toBe('clip.mp4')
    expect(splitName('.hidden')).toEqual({ base: '.hidden', ext: '' })
  })
})

it('middleSplit keeps the whole name, with the end separate', () => {
  const [start, end] = middleSplit('a-very-long-camera-name.MTS')
  expect(start + end).toBe('a-very-long-camera-name.MTS')
  expect(end).toBe('-name.MTS')
  expect(middleSplit('a.mts')).toEqual(['', 'a.mts'])
})

it('formatBytes reads like a phone file manager', () => {
  expect([0, 999, 1500, 12_400_000, 999_999, 2_800_000_000].map(formatBytes)).toEqual([
    '0 B',
    '999 B',
    '1.5 KB',
    '12 MB',
    '1.0 MB',
    '2.8 GB',
  ])
})
