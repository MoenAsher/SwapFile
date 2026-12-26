import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const [light = '', dark = ''] = readFileSync('src/styles/tokens.css', 'utf8').split('@media')
const colours = (css: string) =>
  Object.fromEntries([...css.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]))

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const pairs = [
  ...['ink', 'ink-2', 'accent', 'ok', 'warn', 'err'].flatMap((t) => [
    [t, 'paper'],
    [t, 'surface'],
  ]),
  ['paper', 'ink'],
  ['accent-ink', 'accent'],
  ['band-ink', 'band'],
] as [string, string][]

describe.each([
  ['light', colours(light)],
  ['dark', { ...colours(light), ...colours(dark) }],
])('%s theme', (_name, c) => {
  it.each(pairs)('%s on %s is at least 4.5:1', (text, background) => {
    expect(contrast(c[text]!, c[background]!)).toBeGreaterThanOrEqual(4.5)
  })
})
