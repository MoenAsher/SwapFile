// Lighthouse, mobile, on every route of the built site, one page at a time. Fails when a page is
// under 90 for performance or under 100 for anything else.
//
//   npm run build && node scripts/lighthouse.mjs [route...]
//
// Needs Playwright's Chromium, and fetches Lighthouse with npx. A score short of its target is
// measured twice more and the middle one counts, since other work on the machine slows a page.
import { execFile, spawn } from 'node:child_process'
import { loadavg } from 'node:os'
import { promisify } from 'node:util'
import { chromium } from '@playwright/test'

const PORT = Number(process.env.E2E_PORT ?? 4173)
const BASE = `http://localhost:${PORT}`
const TARGETS = { performance: 90, accessibility: 100, 'best-practices': 100, seo: 100 }
const PDF = 'merge split organize from-images to-images compress number watermark'.split(' ')
const ROUTES = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [
      '/',
      '/video',
      '/pictures',
      '/audio',
      '/pdf',
      ...PDF.map((slug) => `/pdf/${slug}`),
      '/about',
      '/share',
      '/not-found',
    ]

const run = promisify(execFile)

async function measure(route) {
  const { stdout } = await run(
    'npx',
    [
      '--yes',
      'lighthouse',
      BASE + route,
      '--quiet',
      '--output=json',
      '--chrome-flags=--headless=new',
      `--only-categories=${Object.keys(TARGETS).join(',')}`,
    ],
    { env: { ...process.env, CHROME_PATH: chromium.executablePath() }, maxBuffer: 64 * 1024 ** 2 },
  )
  const report = JSON.parse(stdout)
  if (report.runtimeError) throw new Error(`${route}: ${report.runtimeError.message}`)
  const scores = Object.fromEntries(
    Object.keys(TARGETS).map((id) => [id, Math.round(report.categories[id].score * 100)]),
  )
  const failed = Object.values(report.categories).flatMap((category) =>
    category.auditRefs
      .filter((ref) => ref.weight > 0)
      .map((ref) => report.audits[ref.id])
      .filter((audit) => audit.score !== null && audit.score < 0.9)
      .map((audit) => `${audit.id} ${audit.displayValue ?? ''}`.trim()),
  )
  return { scores, failed }
}

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
const short = (runs) =>
  Object.entries(TARGETS).some(([id, target]) => median(runs.map((r) => r.scores[id])) < target)

const server = spawn(
  process.execPath,
  [
    'node_modules/vite/bin/vite.js',
    'preview',
    '--port',
    String(PORT),
    '--strictPort',
    '--bypass-lock',
  ],
  { stdio: 'ignore' },
)
try {
  for (let tries = 0; ; tries++) {
    if (server.exitCode !== null) throw new Error(`Can't serve the build on port ${PORT}.`)
    if (
      await fetch(BASE).then(
        (r) => r.ok,
        () => false,
      )
    )
      break
    if (tries > 100) throw new Error('The preview server did not start.')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  console.log('route | performance | accessibility | best practices | SEO | runs | load')
  let missed = false
  for (const route of ROUTES) {
    const runs = [await measure(route)]
    if (short(runs)) runs.push(await measure(route), await measure(route))
    const scores = Object.keys(TARGETS).map((id) => median(runs.map((r) => r.scores[id])))
    console.log([route, ...scores, runs.length, loadavg()[0].toFixed(1)].join(' | '))
    if (short(runs)) {
      missed = true
      for (const { scores, failed } of runs)
        console.log(`  ${JSON.stringify(scores)} ${failed.join('; ')}`)
    }
  }
  process.exitCode = missed ? 1 : 0
} finally {
  server.kill()
}
