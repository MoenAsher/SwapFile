import { FFmpeg } from '@ffmpeg/ffmpeg'
import { ConversionError, UNREADABLE } from '../../lib/errors'
import { ENGINE_CACHE } from '../../pwa/caches'
import { openInput, readOutput } from './files'
import workerUrl from './ffmpeg.worker.ts?worker&url'
import { createLoader, type FFmpegCore, type LoaderDeps } from './loader'
import { FALLBACK_ARGS, FFPROBE_ARGS, parseFfprobe, parseProbeLog } from './probe'
import { createProgress } from './progress'
import { OUTPUT_MIME, type FfmpegEngine, type ProbeResult } from './types'

/** The page swaps this for a message that knows how big the file is. */
export const OUT_OF_MEMORY = 'This file needs more memory than the browser has.'
export const STALLED = 'This file stopped responding and was skipped.'

const LOG_LINES = 40
/** ffmpeg logs as it goes, so this long without a word means it is stuck. */
const SILENCE_LIMIT = { ffprobe: 60_000, exec: 180_000 }
const MEMORY_LOG =
  /Out of memory|Cannot allocate memory|malloc of size \d+ failed|Cannot enlarge memory|memory access out of bounds|Aborted\(OOM/
const CRASH =
  /RuntimeError|memory|\bOOM\b|allocation failed|RangeError|Aborted\(|crashed|worker failed/i

const aborted = () => new DOMException('The conversion was cancelled.', 'AbortError')

type Listener = (type: string, line: string) => void

export function createFfmpegEngine(overrides: Partial<LoaderDeps> = {}): FfmpegEngine {
  const loader = createLoader({
    createFFmpeg: () => new FFmpeg(),
    workerUrl,
    fetch: (url, init) => fetch(url, init),
    cache: () => caches.open(ENGINE_CACHE),
    isolated: () =>
      globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer !== 'undefined',
    storage: () => localStorage,
    ...overrides,
  })
  const disposal = new AbortController()
  let queue: Promise<unknown> = Promise.resolve()
  let mounts: boolean | null = null

  /** What one queued call works with. */
  function createJob(signal: AbortSignal, cancelled: Promise<never>) {
    const log: string[] = []

    /** Waits for something, unless the call is cancelled first. */
    async function step<T>(work: Promise<T>): Promise<T> {
      const value = await Promise.race([work, cancelled])
      if (signal.aborted) throw aborted()
      return value
    }

    const stalled = () => new ConversionError(STALLED, log.join('\n'))

    /** For work that says nothing as it goes: opening the input and reading the output. */
    async function timed<T>(work: Promise<T>): Promise<T> {
      let timer: ReturnType<typeof setTimeout> | undefined
      const dead = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(stalled()), SILENCE_LIMIT.exec)
      })
      try {
        return await step(Promise.race([work, dead]))
      } finally {
        clearTimeout(timer)
      }
    }

    async function command(
      ffmpeg: FFmpegCore,
      kind: 'exec' | 'ffprobe',
      args: string[],
      listen: Listener,
      progress?: (time: number) => void,
    ): Promise<number> {
      let timer: ReturnType<typeof setTimeout> | undefined
      let fail: (error: Error) => void = () => {}
      const dead = new Promise<never>((_resolve, reject) => (fail = reject))
      const arm = () => {
        clearTimeout(timer)
        timer = setTimeout(() => fail(stalled()), SILENCE_LIMIT[kind])
      }
      const onLog = ({ type, message }: { type: string; message: string }) => {
        arm()
        for (const line of message.split(/[\r\n]+/)) {
          log.push(line)
          listen(type, line)
          // A thread that aborts can leave the command waiting for ever. Core 0.12 also logs a
          // bare "Aborted()" after commands that went well.
          if (/^Aborted\([^)]/.test(line)) fail(new Error(line))
        }
        log.splice(0, log.length - LOG_LINES)
      }
      const onProgress = ({ time }: { time: number }) => {
        arm()
        progress?.(time)
      }
      log.length = 0
      ffmpeg.on('log', onLog)
      ffmpeg.on('progress', onProgress)
      arm()
      try {
        return await step(Promise.race([ffmpeg[kind]([...args]), dead]))
      } finally {
        clearTimeout(timer)
        ffmpeg.off('log', onLog)
        ffmpeg.off('progress', onProgress)
      }
    }

    function failure(): ConversionError {
      const text = log.join('\n')
      return new ConversionError(MEMORY_LOG.test(text) ? OUT_OF_MEMORY : UNREADABLE, text)
    }

    /** Loads the core, opens the file, and leaves the core clean or stopped. */
    async function withInput<T>(
      file: File,
      body: (ffmpeg: FFmpegCore) => Promise<T>,
      singleThread?: boolean,
    ): Promise<T> {
      log.length = 0
      const core = await step(loader.load(singleThread))
      const { ffmpeg } = core
      let release: (() => Promise<unknown>) | undefined
      try {
        const input = await timed(openInput(ffmpeg, file))
        mounts = input.mounted
        release = input.release
        return await body(ffmpeg)
      } catch (error) {
        // A cancelled or crashed core may still be busy, so it can't be asked to tidy up.
        if (signal.aborted) {
          loader.reset()
          throw aborted()
        }
        if (error instanceof ConversionError) {
          if (error.message === OUT_OF_MEMORY || error.message === STALLED) loader.reset()
          throw error
        }
        loader.reset()
        const text = [...log, String(error)].join('\n')
        throw new ConversionError(CRASH.test(String(error)) ? OUT_OF_MEMORY : UNREADABLE, text)
      } finally {
        // A core that won't let go of the input can't take the next one.
        if (release && loader.current() === core) await release().catch(() => loader.reset())
      }
    }

    return { timed, command, failure, withInput, log }
  }

  /** Runs calls one at a time. A cancelled call rejects at once, wherever it is. */
  function schedule<T>(
    signal: AbortSignal | undefined,
    work: (job: ReturnType<typeof createJob>) => Promise<T>,
  ): Promise<T> {
    // Not AbortSignal.any: older iPhones don't have it.
    const either = new AbortController()
    const sources = signal ? [signal, disposal.signal] : [disposal.signal]
    if (sources.some((s) => s.aborted)) return Promise.reject(aborted())
    const abort = () => either.abort()
    sources.forEach((s) => s.addEventListener('abort', abort))
    let cancel = () => {}
    const cancelled = new Promise<never>((_resolve, reject) => (cancel = () => reject(aborted())))
    cancelled.catch(() => {})
    either.signal.addEventListener('abort', cancel)
    const turn = queue.then(() => {
      if (either.signal.aborted) throw aborted()
      return work(createJob(either.signal, cancelled))
    })
    queue = turn.catch(() => {})
    return Promise.race([turn, cancelled]).finally(() =>
      sources.forEach((s) => s.removeEventListener('abort', abort)),
    )
  }

  return {
    async load() {
      await loader.load()
    },

    probe(file, signal) {
      return schedule(signal, async (job): Promise<ProbeResult> => {
        let found: ProbeResult | null = null
        try {
          found = await job.withInput(file, async (ffmpeg) => {
            const json: string[] = []
            // Judged by its answer: core 0.12 returns -1 even after a good one.
            await job.command(ffmpeg, 'ffprobe', FFPROBE_ARGS, (type, line) => {
              if (type === 'stdout') json.push(line)
            })
            return parseFfprobe(json.join('\n'))
          })
        } catch (error) {
          // An engine that won't load can't try the other way either.
          if ((error as Error).name === 'AbortError' || loader.status().state === 'failed')
            throw error
        }
        found ??= await job.withInput(file, async (ffmpeg) => {
          const lines: string[] = []
          await job.command(ffmpeg, 'exec', FALLBACK_ARGS, (_type, line) => lines.push(line))
          return parseProbeLog(lines)
        })
        if (!found || (!found.video && !found.audio))
          throw new ConversionError(UNREADABLE, job.log.join('\n'))
        return found
      })
    },

    run({ file, args, duration, singleThread = false }, { signal, onProgress }) {
      return schedule(signal, (job) =>
        job.withInput(
          file,
          async (ffmpeg) => {
            const path = args.at(-1) ?? ''
            const type =
              OUTPUT_MIME[path.slice(path.lastIndexOf('.') + 1) as keyof typeof OUTPUT_MIME]
            const progress = createProgress(duration, (percent) => {
              if (!signal.aborted) onProgress(percent)
            })
            try {
              const code = await job.command(
                ffmpeg,
                'exec',
                args,
                (_type, line) => progress.line(line),
                progress.time,
              )
              if (code !== 0) throw job.failure()
              return await job.timed(readOutput(ffmpeg, path, type))
            } finally {
              // After a cancel the core is about to be stopped, output and all.
              if (!signal.aborted) void ffmpeg.deleteFile(path).catch(() => {})
            }
          },
          singleThread,
        ),
      )
    },

    status: loader.status,
    subscribe: loader.subscribe,
    mountsInputs: () => mounts,

    dispose() {
      disposal.abort()
      loader.dispose()
    },
  }
}
