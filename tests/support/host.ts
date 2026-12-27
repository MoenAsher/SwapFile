// A host of a test's own that can be stopped, for the tests that let the service worker in.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { extname, join } from 'node:path'
import type { BrowserContext } from '@playwright/test'
import { ffmpegCore } from '../../src/config'
import { isEngineAsset } from '../../src/pwa/caches'
import { cachePath } from './ffmpeg-core'
import { test as base, type Page } from './test'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain',
}

/** public/_headers, as Cloudflare applies it. */
const RULES = readFileSync('public/_headers', 'utf8')
  .split(/\n(?=\/)/)
  .map((block) => {
    const [pattern = '', ...lines] = block.trim().split('\n')
    const headers = lines.map((line) => {
      const at = line.indexOf(':')
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()] as const
    })
    return { prefix: pattern.replace('*', ''), headers }
  })

const built = (dir = 'dist', at = ''): [string, Buffer][] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return built(path, `${at}/${name}`)
    return [[`${at}/${name}`, readFileSync(path)] as [string, Buffer]]
  })

/**
 * The build as a later release would ship it: the app's own scripts under new names, and the old
 * ones gone. The engines keep theirs, as they do while their versions stay.
 */
function nextRelease(files: Map<string, Buffer>): Map<string, Buffer> {
  const names = [...files.keys()]
    .filter((p) => p.startsWith('/assets/') && p.endsWith('.js') && !isEngineAsset(p))
    .map((p) => p.slice('/assets/'.length))
  const rename = (text: string) =>
    names.reduce((t, name) => t.replaceAll(name, name.replace(/\.js$/, '.v2.js')), text)
  return new Map(
    [...files].map(([path, body]) => {
      if (!/\.(html|js|mjs|css)$/.test(path) || isEngineAsset(path)) return [path, body]
      let text = rename(body.toString())
      if (path === '/index.html') text = text.replace('<head>', '<head><meta name="release">')
      // The page changed, so its revision did.
      if (path === '/sw.js') text = text.replace(/(revision:[`"'])(?=[0-9a-f]{64})/, '$1v2')
      return [rename(path), Buffer.from(text)]
    }),
  )
}

const CDN = 'https://cdn.jsdelivr.net'

/**
 * A host of the test's own, so that it can be stopped, and given another release. It stands in for
 * the CDN as well: once a service worker is in charge, WebKit no longer lets a test do that.
 */
async function startHost() {
  let files = new Map<string, Buffer>()
  /** Everything that reached the host. */
  const requests: { method: string; path: string; bytes: number }[] = []
  const sockets = new Set<Socket>()
  const server = createServer((request, response) => {
    let path = new URL(request.url ?? '/', 'http://host').pathname
    const received = { method: request.method ?? '', path, bytes: 0 }
    requests.push(received)
    request.on('data', (chunk: Buffer) => (received.bytes += chunk.length))
    if (path.startsWith('/cdn/')) {
      response.setHeader('Content-Type', TYPES[extname(path)]!)
      return response.end(readFileSync(cachePath(CDN + path.slice('/cdn'.length))))
    }
    if (path === '/index.html') return response.writeHead(307, { Location: '/' }).end()
    // Single-page application: what isn't there gets the page.
    if (!files.has(path)) path = '/index.html'
    for (const { prefix, headers } of RULES)
      if (request.url?.startsWith(prefix))
        for (const [name, value] of headers) response.setHeader(name, value)
    response.setHeader('Content-Type', TYPES[extname(path)] ?? 'application/octet-stream')
    response.end(files.get(path))
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const url = `http://localhost:${(server.address() as AddressInfo).port}`
  files = new Map(
    built().map(([path, body]) => [
      path,
      path.endsWith('.js') ? Buffer.from(body.toString().replaceAll(CDN, `${url}/cdn`)) : body,
    ]),
  )
  return {
    url,
    requests,
    /** Where this build looks for a file of the core. */
    core: (file: string) => ffmpegCore('mt').baseUrl.replace(CDN, `${url}/cdn`) + file,
    release: () => void (files = nextRelease(files)),
    async stop() {
      if (!server.listening) return
      sockets.forEach((socket) => socket.destroy())
      await new Promise((resolve) => server.close(resolve))
    },
  }
}

export type Host = Awaited<ReturnType<typeof startHost>>

export const test = base.extend<{ host: Host }>({
  host: async ({}, provide) => {
    const host = await startHost()
    await provide(host)
    await host.stop()
  },
})

/** Takes the network away altogether. */
export async function goOffline(context: BrowserContext, host: Host) {
  await host.stop()
  await context.setOffline(true)
}

/** Opens the app and waits until the worker is in charge, with everything it downloads. */
export async function install(page: Page, host: Host, path = '/') {
  await page.goto(host.url + path)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
}
