import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFJS_ASSETS } from '../../src/config'
import { CORE_URLS, ENGINE_CACHE, SHELL_PREFIX } from '../../src/pwa/caches'
import { SHARE_FIELD, SHARE_PATH } from '../../src/pwa/messages'
import { createWorker, type Listed } from '../../src/pwa/sw-worker'

const ORIGIN = 'https://app.test'
const absolute = (key: Request | string) =>
  new URL(typeof key === 'string' ? key : key.url, ORIGIN).href
const answer = (body = 'ok', type = 'text/javascript', status = 200) =>
  new Response(body, { status, headers: { 'Content-Type': type } })
const html = () => answer('<!doctype html>', 'text/html; charset=utf-8')

class FakeCache {
  entries = new Map<string, Response>()
  full = false
  match = async (key: Request | string) => this.entries.get(absolute(key))?.clone()
  put = async (key: Request | string, response: Response) => {
    if (this.full) throw new DOMException('Full.', 'QuotaExceededError')
    this.entries.set(absolute(key), response)
  }
  delete = async (key: Request | string) => this.entries.delete(absolute(key))
  keys = async () => [...this.entries.keys()].map((url) => new Request(url))
}

/** Lists names in the order created, as Cache Storage does. */
class FakeCaches {
  all = new Map<string, FakeCache>()
  open = async (name: string) => {
    if (!this.all.has(name)) this.all.set(name, new FakeCache())
    return this.all.get(name) as unknown as Cache
  }
  keys = async () => [...this.all.keys()]
  has = async (name: string) => this.all.has(name)
  delete = async (name: string) => this.all.delete(name)
  paths = (name: string) =>
    [...(this.all.get(name)?.entries.keys() ?? [])].map((u) => u.replace(ORIGIN, ''))
}

let caches: FakeCaches
/** What the host answers with, by path. Anything else gets index.html, as Cloudflare does. */
let host: Record<string, () => Response>
let fetched: [string, RequestInit | undefined][]
let offline: boolean
/** What a share handed over to be kept. */
let stored: File[]
let store: (files: File[]) => Promise<void>

beforeEach(() => {
  caches = new FakeCaches()
  fetched = []
  offline = false
  stored = []
  store = async (files) => void stored.push(...files)
  host = {
    '/': html,
    '/assets/app-1.js': () => answer(),
    '/assets/heic-to-1.js': () => answer(),
    '/fonts/a.woff2': () => answer('font', 'font/woff2'),
  }
})

const LIST: Listed[] = [
  { url: '/', revision: 'r1' },
  { url: '/assets/app-1.js', revision: null },
  { url: '/assets/heic-to-1.js', revision: null },
  { url: '/fonts/a.woff2', revision: 'f1' },
]

const worker = (files = LIST) =>
  createWorker(files, {
    caches,
    origin: ORIGIN,
    store: (files) => store(files),
    async fetch(request, init) {
      const url = new URL(absolute(request))
      fetched.push([url.pathname, init])
      if (offline) throw new TypeError('Failed to fetch')
      return url.origin === ORIGIN && host[url.pathname] ? host[url.pathname]!() : html()
    },
  })

/** A release that differs from LIST only in its page. */
const release = (revision: string): Listed[] => [{ url: '/', revision }, ...LIST.slice(1)]

async function ask(
  sw: ReturnType<typeof worker>,
  path: string,
  { mode, method = 'GET' }: { mode?: string; method?: string } = {},
) {
  const request = new Request(new URL(path, ORIGIN), { method })
  if (mode) Object.defineProperty(request, 'mode', { value: mode })
  const writes: Promise<unknown>[] = []
  const response = sw.respond(request, (work) => writes.push(work))
  if (!response) return null
  const result = await response
  await Promise.all(writes)
  return result
}

describe('install', () => {
  it('downloads the shell, past the HTTP cache where there is a revision, and no engines', async () => {
    const sw = worker()
    await sw.install()
    expect(sw.shellName.startsWith(SHELL_PREFIX)).toBe(true)
    expect(caches.paths(sw.shellName)).toEqual(['/', '/assets/app-1.js', '/fonts/a.woff2'])
    expect(fetched).toEqual([
      ['/', { cache: 'reload' }],
      ['/assets/app-1.js', undefined],
      ['/fonts/a.woff2', { cache: 'reload' }],
    ])
  })

  it('names the shell after the list', () => {
    expect(worker().shellName).toBe(worker().shellName)
    expect(worker(release('r2')).shellName).not.toBe(worker().shellName)
  })

  it.each([
    ['an error', () => answer('gone', 'text/plain', 404)],
    ['index.html standing in', html],
    ['a redirect', () => Object.defineProperty(answer(), 'redirected', { value: true })],
  ])('fails on %s and leaves nothing behind', async (_, response) => {
    host['/assets/app-1.js'] = response
    await expect(worker().install()).rejects.toThrow('/assets/app-1.js')
    expect(await caches.keys()).toEqual([])
  })

  it('leaves a shell that was already there when it fails', async () => {
    await worker().install()
    offline = true
    await expect(worker().install()).rejects.toThrow()
    expect(await caches.keys()).toEqual([worker().shellName])
  })
})

describe('activate', () => {
  const take = async (revision: string) => {
    const sw = worker(release(revision))
    await sw.install()
    await sw.activate()
    return sw.shellName
  }

  it('keeps this shell and the one in charge before it', async () => {
    await take('1')
    const second = await take('2')
    // Waited, and was replaced before it ever took over.
    await worker(release('3')).install()
    const fourth = await take('4')
    expect(await caches.keys()).toEqual([second, fourth])
  })

  it('leaves a newer shell that is still installing', async () => {
    const first = worker(release('1'))
    const second = worker(release('2'))
    await first.install()
    await second.install()
    await first.activate()
    expect(await caches.keys()).toEqual([first.shellName, second.shellName])
  })

  it('deletes only the engine files that nothing uses any more', async () => {
    const engines = (await caches.open(ENGINE_CACHE)) as unknown as FakeCache
    const kept = [
      `${ORIGIN}/assets/heic-to-1.js`,
      `${ORIGIN}${PDFJS_ASSETS}cmaps/78-H.bcmap`,
      CORE_URLS['ffmpeg-mt'][0]!,
      CORE_URLS['ffmpeg-st'][1]!,
    ]
    const old = [
      `${ORIGIN}/assets/heic-to-0.js`,
      `${ORIGIN}/assets/pdfjs-0.0.1/cmaps/78-H.bcmap`,
      'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.0.1/dist/esm/ffmpeg-core.wasm',
    ]
    for (const url of [...kept, ...old]) await engines.put(url, answer())
    await worker().activate()
    expect([...engines.entries.keys()]).toEqual(kept)
  })
})

describe('fetch', () => {
  it('answers every page of the app with the stored index.html and its headers', async () => {
    host['/'] = () =>
      new Response('shell', {
        headers: { 'Content-Type': 'text/html', 'Cross-Origin-Opener-Policy': 'same-origin' },
      })
    const sw = worker()
    await sw.install()
    offline = true
    for (const path of ['/', '/video', '/pdf/merge', '/nowhere', '/index.html', '/?a=1']) {
      const response = await ask(sw, path, { mode: 'navigate' })
      expect(await response!.text()).toBe('shell')
      expect(response!.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin')
    }
  })

  it('leaves a file opened by its own address to the browser', async () => {
    expect(await ask(worker(), '/fonts/a-OFL.txt', { mode: 'navigate' })).toBeNull()
  })

  it('serves built files from any shell, this one first', async () => {
    const before = worker([...LIST, { url: '/assets/gone-0.js', revision: null }])
    host['/assets/gone-0.js'] = () => answer('old chunk')
    host['/fonts/a.woff2'] = () => answer('old font', 'font/woff2')
    await before.install()
    host['/fonts/a.woff2'] = () => answer('new font', 'font/woff2')
    const sw = worker()
    await sw.install()
    offline = true
    expect(await (await ask(sw, '/assets/gone-0.js'))!.text()).toBe('old chunk')
    expect(await (await ask(sw, '/fonts/a.woff2'))!.text()).toBe('new font')
  })

  it.each(['/assets/missing-9.js', '/assets/heic-to-9.js'])(
    'gives a network error, and stores nothing, when index.html answers for %s',
    async (path) => {
      const sw = worker()
      expect((await ask(sw, path))!.type).toBe('error')
      expect(caches.paths(ENGINE_CACHE)).toEqual([])
    },
  )

  it('stores an engine file on first use and serves it from the cache after that', async () => {
    const sw = worker()
    await ask(sw, '/assets/heic-to-1.js')
    expect(caches.paths(ENGINE_CACHE)).toEqual(['/assets/heic-to-1.js'])
    offline = true
    expect(await (await ask(sw, '/assets/heic-to-1.js'))!.text()).toBe('ok')
  })

  it('does not store an engine file that failed', async () => {
    host['/assets/heic-to-1.js'] = () => answer('down', 'text/plain', 500)
    expect((await ask(worker(), '/assets/heic-to-1.js'))!.status).toBe(500)
    expect(caches.paths(ENGINE_CACHE)).toEqual([])
  })

  it('still answers when storage is full', async () => {
    ;((await caches.open(ENGINE_CACHE)) as unknown as FakeCache).full = true
    expect(await (await ask(worker(), '/assets/heic-to-1.js'))!.text()).toBe('ok')
  })

  it('leaves everything else alone', async () => {
    const sw = worker()
    expect(await ask(sw, '/share')).toBeNull()
    expect(await ask(sw, '/video', { method: 'POST', mode: 'navigate' })).toBeNull()
    const elsewhere = 'https://elsewhere.test/share'
    expect(await ask(sw, elsewhere, { method: 'POST', mode: 'navigate' })).toBeNull()
    expect(await ask(sw, 'https://cdn.jsdelivr.net/npm/x.wasm')).toBeNull()
    expect(await ask(sw, '/sw.js')).toBeNull()
  })
})

describe('shared files', () => {
  const form = (...files: File[]) => {
    const data = new FormData()
    for (const file of files) data.append(SHARE_FIELD, file)
    return data
  }
  const share = async (body: BodyInit) => {
    const request = new Request(new URL(SHARE_PATH, ORIGIN), { method: 'POST', body })
    const response = await worker().respond(request, () => {})!
    expect(response.status).toBe(303)
    return response.headers.get('Location')!.replace(ORIGIN, '')
  }
  const clip = new File(['frames'], 'a.mts')

  it('keeps the files, then sends the browser to the page', async () => {
    let finish!: () => void
    store = (files) => {
      stored = files
      return new Promise((resolve) => (finish = resolve))
    }
    let answered = false
    const location = share(form(clip, new File(['%PDF-'], 'b.pdf'))).finally(
      () => (answered = true),
    )
    await vi.waitFor(() => expect(finish).toBeDefined())
    // Not before they are on disk.
    expect(answered).toBe(false)
    finish()
    expect(await location).toBe('/share')
    expect(stored.map((f) => f.name)).toEqual(['a.mts', 'b.pdf'])
    expect(await stored[0]!.text()).toBe('frames')
    expect(fetched).toEqual([])
  })

  it.each([
    ['an empty form', () => new FormData()],
    ['a form with no file chosen', () => form(new File([], ''))],
    [
      'only text',
      () => {
        const data = new FormData()
        data.append(SHARE_FIELD, 'words')
        return data
      },
    ],
  ])('says that %s held nothing', async (_, body) => {
    expect(await share(body())).toBe('/share?problem=empty')
    expect(stored).toEqual([])
    expect(fetched).toEqual([])
  })

  it('says that the data could not be read', async () => {
    expect(await share('not a form')).toBe('/share?problem=unreadable')
    expect(fetched).toEqual([])
  })

  it('says that the files could not be kept', async () => {
    store = async () => {
      throw new DOMException('Full.', 'QuotaExceededError')
    }
    expect(await share(form(clip))).toBe('/share?problem=storage')
    expect(fetched).toEqual([])
  })
})

describe('keep-engines', () => {
  it('stores only our own engine files', async () => {
    await worker().keep([
      `${ORIGIN}/assets/heic-to-1.js`,
      `${ORIGIN}/assets/app-1.js`,
      `${ORIGIN}/assets/avif_enc-missing.wasm`,
      'https://elsewhere.test/assets/heic-to-1.js',
    ])
    expect(caches.paths(ENGINE_CACHE)).toEqual(['/assets/heic-to-1.js'])
  })
})

it('downloads a few files at a time, so that the page is never kept waiting', async () => {
  const names = Array.from({ length: 30 }, (_, i) => `${PDFJS_ASSETS}cmaps/${i}.bcmap`)
  const shell = Array.from({ length: 30 }, (_, i) => ({ url: `/assets/${i}.js`, revision: null }))
  let [now, most, all] = [0, 0, 0]
  const slow = createWorker(shell, {
    caches,
    origin: ORIGIN,
    store,
    async fetch(request) {
      most = Math.max(most, ++now)
      all++
      await new Promise((resolve) => setTimeout(resolve, 1))
      now--
      // One failure doesn't stop the engine files after it.
      return answer('ok', 'application/octet-stream', String(request).includes('/3.') ? 500 : 200)
    },
  })
  await slow.keep(names.map((name) => ORIGIN + name))
  expect([most, all]).toEqual([4, 30])
  expect(caches.paths(ENGINE_CACHE)).toHaveLength(29)

  ;[most, all] = [0, 0]
  await expect(slow.install()).rejects.toThrow('/assets/3.js')
  expect([most, all]).toEqual([4, 30])
})
