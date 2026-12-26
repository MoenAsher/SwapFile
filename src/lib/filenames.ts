export function splitName(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return { base: name, ext: '' }
  return { base: name.slice(0, dot), ext: name.slice(dot + 1).toLowerCase() }
}

/** `<original-base>.<new-ext>`, adding " (2)", " (3)"… when the name is taken. */
export function outputName(original: string, ext: string, taken: Iterable<string> = []): string {
  // Phones and most desktops ignore case in filenames.
  const used = new Set([...taken].map((n) => n.toLowerCase()))
  const { base } = splitName(original)
  let candidate = `${base}.${ext}`
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base} (${n}).${ext}`
  return candidate
}

/** Splits a name so the end stays visible while CSS truncates the start. */
export function middleSplit(name: string, tail = 9): [string, string] {
  const chars = [...name]
  if (chars.length <= tail) return ['', name]
  return [chars.slice(0, -tail).join(''), chars.slice(-tail).join('')]
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = -1
  do {
    value /= 1000
    unit++
  } while (value >= 999.5 && unit < units.length - 1)
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`
}
