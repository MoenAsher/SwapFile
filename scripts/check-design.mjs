// Fails when the build ships something §9 of the spec bans.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const files = (dir, pattern) =>
  readdirSync(dir, { recursive: true })
    .map((f) => join(dir, f))
    .filter((f) => pattern.test(f))

const css = files('dist', /\.(css|html)$/)
if (!css.some((f) => f.endsWith('.css'))) throw new Error('No CSS in dist. Run the build first.')

const rules = [
  [
    css,
    /\b(Inter|Poppins|Figtree|DM Sans|Plus Jakarta Sans|Manrope|Outfit|Space Grotesk)\b/i,
    'banned font',
  ],
  [css, /gradient\(/i, 'gradient'],
  [css, /(box|text)-shadow|drop-shadow/i, 'shadow'],
  [css, /backdrop-filter|blur\(/i, 'blur'],
  [css, /fonts\.(googleapis|gstatic)/i, 'Google Fonts'],
  [
    files('src', /\.tsx?$/),
    /\b(seamless|elevate|journey|tailored|unlock|empower|effortless)|—|\p{Extended_Pictographic}/iu,
    'banned copy',
  ],
]

let failed = false
for (const [paths, pattern, label] of rules)
  for (const path of paths) {
    const hit = readFileSync(path, 'utf8').match(pattern)
    if (!hit) continue
    failed = true
    console.error(`${path}: ${label} "${hit[0]}"`)
  }
if (failed) process.exit(1)
console.log('Design check passed.')
