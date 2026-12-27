import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { BrowserContext } from '@playwright/test'
import { ffmpegCore } from '../../src/config'

const CACHE = 'node_modules/.cache/ffmpeg-core'
export const cachePath = (url: string) => join(CACHE, new URL(url).pathname)

function coreFiles() {
  return (['mt', 'st'] as const).flatMap((mode) => {
    const { baseUrl, js, wasm, worker } = ffmpegCore(mode)
    return [js, wasm, ...(worker ? [worker] : [])].map((f) => ({ ...f, url: baseUrl + f.file }))
  })
}

/** Playwright's global setup: downloads the pinned cores once per checkout. */
export default async function cacheCores() {
  await Promise.all(
    coreFiles().map(async ({ url, sha256 }) => {
      const path = cachePath(url)
      const valid = (data: Uint8Array) => createHash('sha256').update(data).digest('hex') === sha256
      if (existsSync(path) && valid(readFileSync(path))) return
      const response = await fetch(url)
      const data = new Uint8Array(await response.arrayBuffer())
      if (!response.ok || !valid(data)) throw new Error(`Can't cache ${url}: ${response.status}`)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(`${path}.${process.pid}`, data)
      renameSync(`${path}.${process.pid}`, path)
    }),
  )
}

/** Answers the app's requests for the core from the cache, with the CDN's headers. */
export async function serveCore(context: BrowserContext) {
  await context.route('https://cdn.jsdelivr.net/**', (route) =>
    route.fulfill({
      path: cachePath(route.request().url()),
      headers: {
        'access-control-allow-origin': '*',
        'cross-origin-resource-policy': 'cross-origin',
        'content-type': route.request().url().endsWith('.wasm')
          ? 'application/wasm'
          : 'application/javascript',
      },
    }),
  )
}
