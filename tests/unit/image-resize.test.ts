import { describe, expect, it } from 'vitest'
import { fitWithin } from '../../src/engines/image/resize'

describe('fitWithin', () => {
  it.each([
    [60, 80, null, 60, 80],
    [60, 80, 40, 30, 40],
    [80, 60, 40, 40, 30],
    [60, 80, 80, 60, 80],
    [60, 80, 4096, 60, 80],
    [4032, 3024, 2048, 2048, 1536],
    [10000, 2, 100, 100, 1],
  ])('%i x %i within %s', (w, h, max, width, height) => {
    expect(fitWithin(w, h, max)).toEqual({ width, height })
  })
})
