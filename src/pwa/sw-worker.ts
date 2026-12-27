// What the service worker decides: what to download, keep, delete and answer with. No worker
// globals here, so that unit tests can run it with stand-ins.
import { PDFJS_ASSETS } from '../config'
import { CORE_URLS, ENGINE_CACHE, isEngineAsset, SHELL_PREFIX } from './caches'
import { SHARE_PATH } from './messages'
import { receiveShare } from './share-receive'

/** One entry of the list the build fills in. A null revision means the name holds a hash. */
export interface Listed {
  url: string
  revision: string | null
}

export interface WorkerDeps {
  caches: Pick<CacheStorage, 'open' | 'keys' | 'has' | 'delete'>
  fetch(request: Request | string, init?: RequestInit): Promise<Response>
  origin: string
  /** Keeps shared files until the app takes them. */
  store(files: File[]): Promise<void>
}

/** Put in a shell once it has been in charge, to tell it from one that only ever waited. */
const TOOK_OVER = '/__took-over'
/** The host may vary on headers that the request at install time didn't have. */
const MATCH: CacheQueryOptions = { ignoreVary: true }

/** FNV-1a: only has to differ between builds. */
function hash(text: string): string {
  let value = 0x811c9dc5
  for (let i = 0; i < text.length; i++)
    value = Math.imul(value ^ text.charCodeAt(i), 0x01000193) >>> 0
  return value.toString(16).padStart(8, '0')
}

const isHtml = (response: Response) =>
  response.headers.get('Content-Type')?.includes('text/html') ?? false

/** Errors, redirects and the host's index.html standing in for a missing file are never kept. */
const storable = (path: string, response: Response) =>
  response.status === 200 && !response.redirected && (path === '/' || !isHtml(response))

/**
 * How many files are downloaded at once in the background. Safari can leave what the page itself
 * asks for waiting for ever behind a hundred others.
 */
const AT_ONCE = 4

/** Like Promise.allSettled over `work`, a few at a time. */
async function settleAll<T>(
  items: T[],
  work: (item: T) => Promise<unknown>,
): Promise<PromiseSettledResult<unknown>[]> {
  const results: PromiseSettledResult<unknown>[] = []
  const queue = [...items]
  const next = async (): Promise<void> => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift())
      results.push(...(await Promise.allSettled([work(item)])))
  }
  await Promise.all(Array.from({ length: AT_ONCE }, next))
  return results
}

export function createWorker(files: Listed[], { caches, fetch, origin, store }: WorkerDeps) {
  const shellName = SHELL_PREFIX + hash(JSON.stringify(files))
  const listed = new Set(files.map((file) => file.url))
  const cores = Object.values(CORE_URLS).flat()

  const shellNames = async () =>
    (await caches.keys()).filter((name) => name.startsWith(SHELL_PREFIX))

  async function install(): Promise<void> {
    const existed = await caches.has(shellName)
    const shell = await caches.open(shellName)
    const results = await settleAll(
      files.filter(({ url }) => !isEngineAsset(url)),
      async ({ url, revision }) => {
        const response = await fetch(url, revision ? { cache: 'reload' } : undefined)
        if (!storable(url, response)) throw new Error(`${url}: HTTP ${response.status}`)
        await shell.put(url, response)
      },
    )
    const failed = results.find((result) => result.status === 'rejected')
    if (!failed) return
    // One that was there before may be in use.
    if (!existed) await caches.delete(shellName)
    throw failed.reason
  }

  /** Keeps this shell and the one in charge before it, which another tab may still be using. */
  async function deleteOldShells() {
    const names = await shellNames()
    // Later ones may be an update that is installing.
    const older = names.slice(0, names.indexOf(shellName))
    let previous: string | undefined
    for (const name of [...older].reverse())
      if (await (await caches.open(name)).match(TOOK_OVER, MATCH)) {
        previous = name
        break
      }
    await Promise.all(older.filter((name) => name !== previous).map((name) => caches.delete(name)))
    await (await caches.open(shellName)).put(TOOK_OVER, new Response())
  }

  async function deleteOldEngines() {
    if (!(await caches.has(ENGINE_CACHE))) return
    const engines = await caches.open(ENGINE_CACHE)
    for (const request of await engines.keys()) {
      const url = new URL(request.url)
      const ours =
        url.origin === origin && (listed.has(url.pathname) || url.pathname.startsWith(PDFJS_ASSETS))
      if (!ours && !cores.includes(request.url)) await engines.delete(request)
    }
  }

  async function activate(): Promise<void> {
    await deleteOldShells()
    await deleteOldEngines()
  }

  /** Looks in this build's shell first, then in any other. */
  async function fromShells(path: string): Promise<Response | undefined> {
    try {
      const others = (await shellNames()).filter((name) => name !== shellName)
      for (const name of [shellName, ...others]) {
        const found = await (await caches.open(name)).match(path, MATCH)
        if (found) return found
      }
    } catch {
      // Blocked storage: the network will do.
    }
    return undefined
  }

  async function shellFile(path: string, request: Request): Promise<Response> {
    const cached = await fromShells(path)
    if (cached) return cached
    const response = await fetch(request)
    if (path.startsWith('/assets/') && (response.redirected || isHtml(response)))
      return Response.error()
    return response
  }

  /** The app itself, with the headers it was stored with, which keep the page isolated. */
  async function page(request: Request): Promise<Response> {
    try {
      const found = await (await caches.open(shellName)).match('/', MATCH)
      if (found) return found
    } catch {
      // As above.
    }
    return fetch(request)
  }

  /** Cache first, stored on first use. `later` holds the worker up until the copy is written. */
  async function engineFile(
    path: string,
    request: Request | string,
    later: (work: Promise<unknown>) => void,
  ): Promise<Response> {
    try {
      const found = await (await caches.open(ENGINE_CACHE)).match(request, MATCH)
      if (found) return found
    } catch {
      // As above.
    }
    const response = await fetch(request)
    if (storable(path, response)) {
      const copy = response.clone()
      later(
        caches
          .open(ENGINE_CACHE)
          .then((engines) => engines.put(request, copy))
          // Full storage: the file is fetched again next time.
          .catch(() => {}),
      )
    } else if (response.redirected || isHtml(response)) return Response.error()
    return response
  }

  /** The answer to a request, or null to leave it to the browser. */
  function respond(
    request: Request,
    later: (work: Promise<unknown>) => void,
  ): Promise<Response> | null {
    const url = new URL(request.url)
    if (url.origin !== origin) return null
    const path = url.pathname
    // Shared files. The host must never get them, so this is answered here whatever happens.
    if (request.method === 'POST' && path === SHARE_PATH)
      return receiveShare(request, origin, store)
    if (request.method !== 'GET') return null
    if (request.mode === 'navigate') {
      // A file opened by its own address, such as a licence, is not a page of the app.
      const isFile = path !== '/index.html' && path.slice(path.lastIndexOf('/')).includes('.')
      if (!isFile) return page(request)
    }
    if (isEngineAsset(path)) return engineFile(path, request, later)
    if (path.startsWith('/assets/') || listed.has(path)) return shellFile(path, request)
    return null
  }

  /** Stores engine files that a page loaded before the worker could see it do so. */
  async function keep(urls: string[]): Promise<void> {
    await settleAll(urls, async (address) => {
      const url = new URL(address, origin)
      if (url.origin !== origin || !isEngineAsset(url.pathname)) return
      const writes: Promise<unknown>[] = []
      await engineFile(url.pathname, url.href, (work) => writes.push(work))
      await Promise.all(writes)
    })
  }

  return { shellName, install, activate, respond, keep }
}
