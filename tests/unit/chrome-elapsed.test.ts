import { describe, expect, it } from 'vitest'
import { formatElapsed } from '../../src/components/elapsed'

describe('formatElapsed', () => {
  it.each([
    [0, '0:00'],
    [999, '0:00'],
    [7_000, '0:07'],
    [750_000, '12:30'],
    [3_600_000, '1:00:00'],
    [3_725_000, '1:02:05'],
    [-500, '0:00'],
  ])('%i ms is %s', (ms, text) => {
    expect(formatElapsed(ms)).toBe(text)
  })
})
