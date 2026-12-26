import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const colours = Object.fromEntries(
  [...readFileSync('src/styles/tokens.css', 'utf8').matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(
    (m) => [m[1], m[2]],
  ),
)

function luminance(token: string): number {
  const hex = colours[token]
  if (!hex) throw new Error(`No colour token --${token}`)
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
const on = (foregrounds: string[], backgrounds: string[]): [string, string][] =>
  foregrounds.flatMap((f) => backgrounds.map((b): [string, string] => [f, b]))

const TEXT = [
  // Content. bevel-lo is behind thumbnails and logs.
  ...on(['ink', 'ink-2'], ['desk', 'window', 'window-2', 'bevel-lo']),
  ...on(['ok', 'err'], ['desk', 'window', 'window-2']),
  ...on(['warn'], ['window']),
  // Both ends of each gradient: title bar, taskbar and start button.
  ...on(['ink', 'title-ink'], ['title-a', 'title-b']),
  ...on(['title-ink'], ['start-a', 'start-b', 'close', 'select']),
  // Hovered and disabled buttons, and the skip link.
  ...on(['ink'], ['line']),
  ...on(['desk'], ['ink']),
]

const NON_TEXT = [
  // Focus ring: blue on content, white on blue chrome and selected items.
  ...on(['select'], ['desk', 'window', 'window-2']),
  ...on(['title-ink'], ['title-a', 'title-b', 'select']),
  // Borders of the number, list and colour fields.
  ...on(['ink-2'], ['window', 'bevel-lo']),
  // Progress blocks in their track.
  ...on(['progress'], ['bevel-lo']),
]

describe('contrast', () => {
  it.each(TEXT)('%s on %s is at least 4.5:1', (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5)
  })

  it.each(NON_TEXT)('%s on %s is at least 3:1', (mark, background) => {
    expect(contrast(mark, background)).toBeGreaterThanOrEqual(3)
  })
})
