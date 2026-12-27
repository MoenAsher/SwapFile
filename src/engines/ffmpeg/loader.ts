import type { FFmpeg } from '@ffmpeg/ffmpeg'
import { FFMPEG_CORE_VERSION, ffmpegCore } from '../../config'
import { ConversionError } from '../../lib/errors'
import type { EngineMode, EngineStatus } from './types'

export const NOT_DOWNLOADED =
  "The video engine couldn't be downloaded. Check your connection and try again."
export const NOT_STARTED = "The video engine couldn't start. Reload the page and try again."

const MT_START_LIMIT = 15_000
/** There is nothing to fall back to, so this one is only there to end a hang. */
const ST_START_LIMIT = 60_000
/** A download that sends nothing for this long is given up. */
const STALL_LIMIT = 30_000
const REMEMBERED = `ffmpeg-single-thread:${FFMPEG_CORE_VERSION}`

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
  const cache = new Map<string, Blob>()
  const disposal = new AbortController()
  let status: EngineStatus = { state: 'idle' }
  let core: LoadedCore | null = null
  let pending: Promise<LoadedCore> | null = null
  let singleThread = false

  const disposed = () => new DOMException('The video engine was closed.', 'AbortError')

  function setStatus(next: EngineStatus) {
    status = next
    listeners.forEach((listener) => listener(next))
  }

  const canThread = () => deps.isolated() && !remembered()

  function remembered(): boolean {
    try {
      return singleThread || deps.storage().getItem(REMEMBERED) !== null
    } catch {
      return singleThread
    }
  }

  function remember() {
    singleThread = true
    try {
      deps.storage().setItem(REMEMBERED, '1')
    } catch {
      // Then it is only remembered until the page is closed.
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
      const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
      if (hex.join('') !== sha256) throw new Error(`${url}: the SHA-256 doesn't match.`)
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
    let loaded = files.reduce((sum, f) => sum + (cache.has(baseUrl + f.file) ? f.bytes : 0), 0)
    const report = () =>
      setStatus({ state: 'downloading', loaded: Math.min(loaded, total), total, downloadMB })
    if (loaded < total) report()

    const get = async ({ file, sha256 }: { file: string; sha256: string }) => {
      const url = baseUrl + file
      const cached = cache.get(url)
      if (cached) return cached
      const type = file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'
      const blob = await fetchChecked(url, sha256, type, (bytes) => {
        loaded += bytes
        report()
      })
      cache.set(url, blob)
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
      cache.clear()
      listeners.clear()
    },
  }
}
