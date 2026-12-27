/** First and last page, from 1. A single page has both the same. */
export type PageRange = readonly [from: number, to: number]

export type ParsedRanges = { ok: true; ranges: PageRange[] } | { ok: false; problem: string }

const HOW = 'Use page numbers and ranges, such as 1-3, 5, 8-10.'

/** Reads "1-3, 5, 8-10". Keeps the order typed, and ranges may overlap. */
export function parsePageRanges(text: string, pageCount: number): ParsedRanges {
  const problem = (message: string): ParsedRanges => ({ ok: false, problem: message })
  if (!text.trim()) return problem(HOW)
  const ranges: PageRange[] = []
  for (const part of text.split(',')) {
    // Phones like to turn a hyphen into a dash.
    const match = /^\s*(\d+)\s*(?:[-\u2010-\u2015]\s*(\d+)\s*)?$/.exec(part)
    if (!match) return problem(HOW)
    const from = Number(match[1])
    const to = Number(match[2] ?? match[1])
    if (from < 1 || to < 1) return problem('Pages start at 1.')
    if (from > to) return problem(`"${part.trim()}" runs backwards. Put the lower page first.`)
    if (to > pageCount) {
      return problem(`This PDF has ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}.`)
    }
    ranges.push([from, to])
  }
  return { ok: true, ranges }
}

/** "1-3", or "5" for a single page. */
export const rangeLabel = ([from, to]: PageRange) => (from === to ? `${from}` : `${from}-${to}`)

export const inRanges = (page: number, ranges: readonly PageRange[]) =>
  ranges.some(([from, to]) => page >= from && page <= to)
