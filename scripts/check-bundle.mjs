// Fails when the JavaScript that Home needs passes 150 KB gzipped.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const LIMIT = 150_000
const html = readFileSync('dist/index.html', 'utf8')
const scripts = [...html.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((m) => m[1])
if (!scripts.length) throw new Error('No scripts found in dist/index.html.')
const total = scripts.reduce((n, s) => n + gzipSync(readFileSync(join('dist', s))).length, 0)
console.log(`Initial JS: ${(total / 1000).toFixed(1)} KB gzipped (limit ${LIMIT / 1000} KB)`)
if (total > LIMIT) process.exit(1)
