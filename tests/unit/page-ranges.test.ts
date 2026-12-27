import { describe, expect, it } from 'vitest'
import { inRanges, parsePageRanges, rangeLabel } from '../../src/lib/pageRanges'

describe('parsePageRanges', () => {
  it.each([
    ['1-3, 5, 8-10', [[1, 3], [5, 5], [8, 10]]], // prettier-ignore
    ['1-2, 3', [[1, 2], [3, 3]]], // prettier-ignore
    [' 7 ', [[7, 7]]],
    ['4\u20136', [[4, 6]]],
    ['5, 1-2, 2', [[5, 5], [1, 2], [2, 2]]], // prettier-ignore
  ])('reads %s', (text, ranges) => {
    expect(parsePageRanges(text, 10)).toEqual({ ok: true, ranges })
  })

  it.each([
    ['', 'Use page numbers'],
    ['1,', 'Use page numbers'],
    ['a-b', 'Use page numbers'],
    ['1.5', 'Use page numbers'],
    ['0', 'Pages start at 1.'],
    ['3-1', '"3-1" runs backwards.'],
    ['9-11', 'This PDF has 10 pages.'],
  ])('explains %j', (text, problem) => {
    expect(parsePageRanges(text, 10)).toEqual({
      ok: false,
      problem: expect.stringContaining(problem),
    })
  })
})

it('labels a range and tells what is in it', () => {
  expect([[1, 3] as const, [5, 5] as const].map(rangeLabel)).toEqual(['1-3', '5'])
  expect([1, 3, 4, 5].filter((p) => inRanges(p, [[1, 3], [5, 5]]))).toEqual([1, 3, 5]) // prettier-ignore
})
