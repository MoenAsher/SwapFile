import type { FFmpeg } from '@ffmpeg/ffmpeg'
import { ffmpegCore } from '../../config'
import { ConversionError } from '../../lib/errors'
import { SINGLE_THREAD_KEY } from './mode'
import type { EngineMode, EngineStatus } from './types'

export const NOT_DOWNLOADED =
  "The engine couldn't be downloaded. Check your connection and try again."
export const NOT_STARTED = "The engine couldn't start. Reload the page and try again."

const MT_START_LIMIT = 15_000
/** There is nothing to fall back to, so this one is only there to end a hang. */
const ST_START_LIMIT = 60_000
/** A download that sends nothing for this long is given up. */
const STALL_LIMIT = 30_000
/** Safari's storage can leave a call unanswered, so a stored file isn't waited for for ever. */
const LOOKUP_LIMIT = 10_000

export type FFmpegCore = Pick<
  FFmpeg,
  | 'load'
  | 'exec'
  | 'ffprobe'
  | 'mount'
  | 'unmount'
  | 'createDir'
  | 'writeFile'
  | 'deleteFile'
  | 'open'
  | 'read'
  | 'readFile'
  | 'close'
  | 'terminate'
  | 'on'
  | 'off'
>

export interface LoaderDeps {
  createFFmpeg(): FFmpegCore
  /** Address of the built ffmpeg.worker.ts. */
  workerUrl: string
  fetch(url: string, init: { signal: AbortSignal }): Promise<Response>
  /** Where downloaded files are kept between visits. May fail where storage is blocked. */
  cache(): Promise<Pick<Cache, 'match' | 'put' | 'delete'>>
  /** Whether threads can be used. */
  isolated(): boolean
  /** May throw, as localStorage does when storage is blocked. */
  storage(): Pick<Storage, 'getItem' | 'setItem'>
}

export interface LoadedCore {
  ffmpeg: FFmpegCore
  mode: EngineMode
  urls: string[]
}

interface Downloaded {
  js: Blob
  wasm: Blob
  worker?: Blob
}

/** Owns the one core: downloading it, starting it, and stopping it. */
export function createLoader(deps: LoaderDeps) {
  const listeners = new Set<(status: EngineStatus) => void>()
  const held = new Map<string, Blob>()
  const disposal = new AbortController()
  let status: EngineStatus = { state: 'idle' }
  let core: LoadedCore | null = null
  let pending: Promise<LoadedCore> | null = null
  let singleThread = false

  const disposed = () => new DOMException('The engine was closed.', 'AbortError')

  function setStatus(next: EngineStatus) {
    status = next
    listeners.forEach((listener) => listener(next))
  }

  const canThread = () => deps.isolated() && !remembered()

  function remembered(): boolean {
    try {
      return singleThread || deps.storage().getItem(SINGLE_THREAD_KEY) !== null
    } catch {
      return singleThread
    }
  }

  function remember() {
    singleThread = true
    try {
      deps.storage().setItem(SINGLE_THREAD_KEY, '1')
    } catch {
      // Then it is only remembered until the page is closed.
    }
  }

  async function matches(blob: Blob, sha256: string): Promise<boolean> {
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
    const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
    return hex.join('') === sha256
  }

  /** The stored copy, if there is a sound one and storage answers. */
  async function stored(url: string, sha256: string, type: string): Promise<Blob | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => (timer = setTimeout(resolve, LOOKUP_LIMIT, null)))
    try {
      return await Promise.race([lookUp(url, sha256, type), late])
    } finally {
      clearTimeout(timer)
    }
  }

  /** A damaged copy is removed. */
  async function lookUp(url: string, sha256: string, type: string): Promise<Blob | null> {
    try {
      const cache = await deps.cache()
      const found = await cache.match(url)
      if (!found) return null
      const blob = new Blob([await found.arrayBuffer()], { type })
      if (await matches(blob, sha256)) return blob
      await cache.delete(url)
    } catch {
      // Blocked storage, or a copy that can't be read: download it.
    }
    return null
  }

  async function store(url: string, blob: Blob) {
    try {
      const cache = await deps.cache()
      await cache.put(url, new Response(blob, { headers: { 'Content-Type': blob.type } }))
    } catch {
      // Full or blocked storage never stops a conversion.
    }
  }

  async function fetchChecked(
    url: string,
    sha256: string,
    type: string,
    received: (bytes: number) => void,
  ): Promise<Blob> {
    const stall = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(() => stall.abort(), STALL_LIMIT)
    }
    const stop = () => stall.abort()
    disposal.signal.addEventListener('abort', stop)
    try {
      arm()
      const response = await deps.fetch(url, { signal: stall.signal })
      if (!response.ok || !response.body) throw new Error(`${url}: HTTP ${response.status}`)
      const reader = response.body.getReader()
      const parts: Uint8Array<ArrayBuffer>[] = []
      for (;;) {
        arm()
        const { done, value } = await reader.read()
        if (done) break
        parts.push(value)
        received(value.length)
      }
      const blob = new Blob(parts, { type })
      if (!(await matches(blob, sha256))) throw new Error(`${url}: the SHA-256 doesn't match.`)
      return blob
    } finally {
      clearTimeout(timer)
      disposal.signal.removeEventListener('abort', stop)
    }
  }

  /** Files that passed are kept, so that loading again doesn't download again. */
  async function download(mode: EngineMode): Promise<Downloaded> {
    const { baseUrl, downloadMB, js, wasm, worker } = ffmpegCore(mode)
    const files = [js, wasm, ...(worker ? [worker] : [])]
    const total = files.reduce((sum, f) => sum + f.bytes, 0)
    const typeOf = (file: string) =>
      file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'
    // What an earlier visit stored is found first, so that only the rest counts as downloading.
    for (const { file, sha256 } of files) {
      const url = baseUrl + file
      const found = !held.has(url) && (await stored(url, sha256, typeOf(file)))
      if (found) held.set(url, found)
    }
    if (disposal.signal.aborted) throw disposed()
    let loaded = files.reduce((sum, f) => sum + (held.has(baseUrl + f.file) ? f.bytes : 0), 0)
    const report = () =>
      setStatus({ state: 'downloading', loaded: Math.min(loaded, total), total, downloadMB })
    if (loaded < total) report()

    const get = async ({ file, sha256 }: { file: string; sha256: string }) => {
      const url = baseUrl + file
      const already = held.get(url)
      if (already) return already
      const blob = await fetchChecked(url, sha256, typeOf(file), (bytes) => {
        loaded += bytes
        report()
      })
      held.set(url, blob)
      // Not waited for: the conversion doesn't need the copy.
      void store(url, blob)
      return blob
    }
    try {
      return {
        js: await get(js),
        wasm: await get(wasm),
        ...(worker && { worker: await get(worker) }),
      }
    } catch (error) {
      throw new ConversionError(NOT_DOWNLOADED, String(error))
    }
  }

  const revoke = (urls: string[]) => urls.forEach((url) => URL.revokeObjectURL(url))

  async function start(mode: EngineMode, files: Downloaded, limit: number): Promise<LoadedCore> {
    if (disposal.signal.aborted) throw disposed()
    setStatus({ state: 'starting' })
    const ffmpeg = deps.createFFmpeg()
    const coreURL = URL.createObjectURL(files.js)
    const wasmURL = URL.createObjectURL(files.wasm)
    const workerURL = files.worker && URL.createObjectURL(files.worker)
    const urls = [coreURL, wasmURL, ...(workerURL ? [workerURL] : [])]
    let timer: ReturnType<typeof setTimeout> | undefined
    let stop = () => {}
    const gaveUp = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`The ${mode} core didn't start in time.`)), limit)
      stop = () => reject(disposed())
      disposal.signal.addEventListener('abort', stop)
    })
    try {
      await Promise.race([
        ffmpeg.load({ classWorkerURL: deps.workerUrl, coreURL, wasmURL, workerURL }),
        gaveUp,
      ])
      return { ffmpeg, mode, urls }
    } catch (error) {
      ffmpeg.terminate()
      revoke(urls)
      throw error
    } finally {
      clearTimeout(timer)
      disposal.signal.removeEventListener('abort', stop)
    }
  }

  async function startBest(singleThread: boolean): Promise<LoadedCore> {
    let failedThreads = false
    if (!singleThread && canThread()) {
      const files = await download('mt')
      try {
        return await start('mt', files, MT_START_LIMIT)
      } catch (error) {
        if (disposal.signal.aborted) throw error
        failedThreads = true
      }
    }
    const started = await start('st', await download('st'), ST_START_LIMIT)
    // Only now: if this one had failed too, the threads weren't what was wrong.
    if (failedThreads) remember()
    return started
  }

  async function boot(singleThread: boolean): Promise<LoadedCore> {
    try {
      core = await startBest(singleThread)
      setStatus({ state: 'ready', mode: core.mode })
      return core
    } catch (error) {
      if (disposal.signal.aborted) throw disposed()
      const failure =
        error instanceof ConversionError ? error : new ConversionError(NOT_STARTED, String(error))
      setStatus({ state: 'failed', message: failure.message, log: failure.log })
      throw failure
    }
  }

  /** Stops the core. The next load() starts another. */
  function reset() {
    if (!core) return
    core.ffmpeg.terminate()
    revoke(core.urls)
    core = null
    setStatus({ state: 'idle' })
  }

  return {
    /**
     * Without an argument, whichever core is running will do. True asks for the single-threaded
     * one, false for the best this device has; the wrong one is stopped first.
     */
    async load(singleThread?: boolean): Promise<LoadedCore> {
      while (pending) await pending
      if (disposal.signal.aborted) throw disposed()
      const wanted = singleThread === undefined ? null : singleThread || !canThread() ? 'st' : 'mt'
      if (core && (!wanted || core.mode === wanted)) return core
      reset()
      pending = boot(singleThread === true).finally(() => (pending = null))
      return pending
    },
    current: () => core,
    reset,
    status: () => status,
    subscribe(listener: (status: EngineStatus) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    dispose() {
      disposal.abort()
      reset()
      held.clear()
      listeners.clear()
    },
  }
}
