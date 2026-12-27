// Fails when the build ships something that §9 of the spec or the design addendum bans.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const files = (dir, pattern) =>
  readdirSync(dir, { recursive: true })
    .map((f) => join(dir, f))
    .filter((f) => pattern.test(f))
const problems = []

if (!existsSync('dist') || !files('dist', /\.css$/).length)
  throw new Error('No CSS in dist. Run the build first.')

function ban(paths, pattern, label, read = (p) => readFileSync(p, 'utf8')) {
  for (const path of paths) {
    const hit = read(path).match(pattern)
    if (hit) problems.push(`${path}: ${label} "${hit[0].slice(0, 80)}"`)
  }
}

const css = files('dist', /\.(css|html)$/)
ban(
  css,
  /\b(Inter|Poppins|Figtree|DM Sans|Plus Jakarta Sans|Manrope|Outfit|Space Grotesk)\b/i,
  'banned font',
)
ban(css, /text-shadow|drop-shadow/i, 'shadow')
ban(css, /backdrop-filter|blur\(/i, 'blur')
ban(css, /fonts\.(googleapis|gstatic)/i, 'Google Fonts')

// Gradients belong only to the title bar, taskbar and start button. Those three are global
// class names, so their selectors survive the build. A box-shadow may only be the one small
// hard shadow, and only on a window.
const CHROME = /^\.(title-bar|taskbar|start-button)(?![\w-])/
const WINDOW = /^\.window(?![\w-])/
const HARD_SHADOW =
  /^2px 2px( 0(px)?){0,2} (#00000080|rgba?\(0 ?[, ] ?0 ?[, ] ?0 ?[,/] ?(0?\.5|50%)\))$/
for (const path of css) {
  // Innermost rules only. A gradient in a token would dodge the selector test, so it fails too.
  for (const [, selector, body] of readFileSync(path, 'utf8').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const every = (pattern) => selector.split(',').every((s) => pattern.test(s.trim()))
    if (/gradient\(/i.test(body) && !every(CHROME))
      problems.push(`${path}: gradient outside the chrome styles, in "${selector.trim()}"`)
    for (const [, value] of body.matchAll(/box-shadow:([^;]+)/g))
      if (value.trim() !== 'none' && !(every(WINDOW) && HARD_SHADOW.test(value.trim())))
        problems.push(`${path}: box-shadow "${value.trim()}" in "${selector.trim()}"`)
  }
}
ban(files('src', /\.tsx?$/), /gradient\(|boxShadow/, 'inline gradient or shadow')

// Trademarks. Library code may mention an operating system; what we write may not.
const stripComments = (p) =>
  readFileSync(p, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
const TRADEMARK = /\b(Windows|XP)\b/
const LIBRARY_CHUNK = /^(heic|avif|webp|pdf)/
ban([...files('src', /\.(tsx?|css)$/), 'index.html'], TRADEMARK, 'trademark', stripComments)
ban(files('dist', /\.(html|css|webmanifest|svg|txt)$/), TRADEMARK, 'trademark')
ban(
  files('dist', /\.js$/).filter((f) => !LIBRARY_CHUNK.test(basename(f))),
  /["'`][^"'`;(){}=,]*\b(Windows|XP)\b[^"'`;(){}=,]*["'`]/,
  'trademark',
)

// Only our own open-licence fonts may ship, which also rules out every Microsoft font file. pdf.js
// brings Liberation Sans, also open, to draw PDFs that name a font but don't contain it.
const PDFJS_FONTS = /assets\/pdfjs-[\d.]+\/standard_fonts\/LiberationSans-\w+\.ttf$/
const OUR_FONTS = /^(archivo|public-sans|ibm-plex-mono)-latin(-ext)?\.woff2$/
for (const path of files('dist', /\.(woff2?|ttf|otf|ttc|eot)$/i))
  if (!OUR_FONTS.test(basename(path)) && !PDFJS_FONTS.test(path))
    problems.push(`${path}: font file not on the allowed list`)

ban(
  files('src', /\.tsx?$/),
  /\b(seamless|elevate|journey|tailored|unlock(?!ing is not supported)|empower|effortless)|—|\p{Extended_Pictographic}/iu,
  'banned copy',
)

// The app's old name, in anything git tracks or would track. Spelled in two parts so that this
// file passes its own check.
const OLD_NAME = new RegExp('re' + 'cast', 'i')
const ours = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && existsSync(f))
ban(ours, OLD_NAME, 'old name', (p) => `${p}\n${readFileSync(p, 'latin1')}`)
ban(files('dist', /\.(html|css|js|webmanifest|svg|txt)$/), OLD_NAME, 'old name')

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('Design check passed.')
