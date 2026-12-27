// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_VIDEO_SETTINGS,
  type EngineStatus,
  type ProbeResult,
  type RunOptions,
  type RunRequest,
  type VideoSettings,
} from '../../src/engines/ffmpeg/types'
import { UNREADABLE } from '../../src/lib/errors'
import type { ToolId } from '../../src/queue/types'

const OUT_OF_MEMORY = 'out of memory'

// The modules are reloaded for each test, and the error class with them.
let ConversionError: typeof import('../../src/lib/errors').ConversionError

const PROBE: ProbeResult = {
  container: 'mpegts',
  duration: 3,
  video: { index: 0, codec: 'h264', width: 1920, height: 1080, fps: 25, interlaced: true },
  audio: { index: 1, codec: 'ac3', sampleRate: 48000, channels: 1 },
}

const aborted = () => new DOMException('', 'AbortError')

/** Probes wait to be answered; runs are answered by `onRun`. */
class FakeEngine {
  disposed = false
  loads = 0
  state: EngineStatus = { state: 'idle' }
  listeners = new Set<(status: EngineStatus) => void>()
  probes: { name: string; answer: (p?: ProbeResult) => void; fail: (e: unknown) => void }[] = []
  runs: RunRequest[] = []
  onRun = async (_request: RunRequest, _options: RunOptions) => new Blob(['out'])
  loadFails = false

  set(status: EngineStatus) {
    this.state = status
    this.listeners.forEach((listener) => listener(status))
  }
  load = async () => {
    this.loads++
    if (this.loadFails) {
      this.set({ state: 'failed', message: 'no', log: '' })
      throw new ConversionError('no')
    }
    this.set({ state: 'ready', mode: 'mt' })
  }
  probe = (file: File, signal?: AbortSignal) =>
    new Promise<ProbeResult>((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(aborted()))
      this.probes.push({
        name: file.name,
        answer: (p = PROBE) => resolve(p),
        fail: (e) => reject(e),
      })
    })
  run = (request: RunRequest, options: RunOptions) => {
    this.runs.push(request)
    return this.onRun(request, options)
  }
  status = () => this.state
  subscribe = (listener: (status: EngineStatus) => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  mountsInputs = () => true
  dispose = () => void (this.disposed = true)
}

let engines: FakeEngine[] = []
let prepare: (engine: FakeEngine) => void = () => {}

vi.mock('../../src/engines/ffmpeg/client', () => ({
  OUT_OF_MEMORY: 'out of memory',
  createFfmpegEngine: () => {
    const engine = new FakeEngine()
    prepare(engine)
    engines.push(engine)
    return engine
  },
}))

/** Fresh copies of the modules, which keep the engine and the queue to themselves. */
async function fresh() {
  vi.resetModules()
  ;({ ConversionError } = await import('../../src/lib/errors'))
  return {
    media: await import('../../src/features/media/engine'),
    runner: await import('../../src/features/media/runner'),
    queue: (await import('../../src/queue/store')).useQueue,
    scheduler: await import('../../src/queue/scheduler'),
  }
}
type App = Awaited<ReturnType<typeof fresh>>

let app: App
let unmounts: (() => void)[] = []

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 5)))

/** A page using the engine, as Video does. */
async function visit(tool: ToolId = 'video') {
  const seen: EngineStatus[] = []
  function Page() {
    seen.push(app.media.useMediaEngine(tool))
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(createElement(Page)))
  const leave = () => {
    act(() => root.unmount())
    unmounts = unmounts.filter((u) => u !== leave)
  }
  unmounts.push(leave)
  await flush()
  return { leave, status: () => seen.at(-1)! }
}

function add(...names: string[]) {
  app.queue.getState().addDetected(
    'video',
    names.map((name) => ({
      file: new File(['x'], name),
      detected: { kind: 'video', format: 'mts' },
    })),
  )
}
const jobs = () => app.queue.getState().jobs
const engine = () => engines.at(-1)!
const probed = () => engine().probes.map((p) => p.name)

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  engines = []
  prepare = () => {}
  // Node can't read a jsdom Blob.
  URL.createObjectURL = () => 'blob:out'
  URL.revokeObjectURL = () => {}
  app = await fresh()
})
afterEach(() => [...unmounts].forEach((leave) => leave()))

describe('the engine', () => {
  it('loads with the page and is released when it closes', async () => {
    const page = await visit()
    expect(engine().loads).toBe(1)
    expect(page.status()).toEqual({ state: 'ready', mode: 'mt' })
    page.leave()
    await flush()
    expect(engine().disposed).toBe(true)
    await visit()
    expect(engines).toHaveLength(2)
  })

  it('is one engine for every caller', async () => {
    await visit()
    await app.media.loadEngine()
    expect(engines).toHaveLength(1)
  })

  it.each(['video', 'audio'] as const)('is kept until a %s run ends', async (tool) => {
    const page = await visit(tool)
    app.queue
      .getState()
      .addDetected(tool, [{ file: new File(['x'], 'a'), detected: { kind: tool, format: 'x' } }])
    let finish = () => {}
    const run = app.scheduler.startRun(
      tool,
      () => new Promise((resolve) => (finish = () => resolve({ blob: new Blob(), ext: 'mp4' }))),
    )
    page.leave()
    await flush()
    expect(engine().disposed).toBe(false)
    finish()
    await run
    await flush()
    expect(engine().disposed).toBe(true)
  })

  it('tries again on the next visit after a failed download', async () => {
    prepare = (e) => (e.loadFails = true)
    add('a.mts')
    const page = await visit()
    expect(page.status().state).toBe('failed')
    engine().probes[0]?.fail(new ConversionError('no'))
    await flush()
    const tried = engine().probes.length
    // A store change doesn't set off another download.
    app.queue.getState().updateJob(jobs()[0]!.id, { progress: 0 })
    await flush()
    expect(engine().probes).toHaveLength(tried)
    page.leave()

    prepare = () => {}
    await visit()
    expect(probed()).toEqual(['a.mts'])
    engine().probes[0]!.answer()
    await flush()
    expect(jobs()[0]!.probe).toEqual(PROBE)
  })
})

describe('probing', () => {
  it('takes one file at a time, as files arrive', async () => {
    add('a.mts')
    await visit()
    add('b.mts')
    await flush()
    expect(probed()).toEqual(['a.mts'])
    engine().probes[0]!.answer()
    await flush()
    expect(probed()).toEqual(['a.mts', 'b.mts'])
    expect(jobs()[0]!.probe).toEqual(PROBE)
  })

  it('leaves a file it cannot read waiting, and does not ask again', async () => {
    add('bad.mts', 'b.mts')
    await visit()
    engine().probes[0]!.fail(new ConversionError(UNREADABLE))
    await flush()
    engine().probes[1]!.answer()
    await flush()
    expect(probed()).toEqual(['bad.mts', 'b.mts'])
    expect(jobs()[0]!.status).toBe('waiting')
    expect(jobs()[0]!.probe).toBeUndefined()
  })

  it('drops the probe of a removed file', async () => {
    add('a.mts', 'b.mts')
    await visit()
    app.queue.getState().removeJob(jobs()[0]!.id)
    await flush()
    // Stopping it would restart the engine, so the next file waits its turn.
    expect(probed()).toEqual(['a.mts'])
    engine().probes[0]!.answer()
    await flush()
    expect(probed()).toEqual(['a.mts', 'b.mts'])
    engine().probes[1]!.answer()
    await flush()
    expect(jobs().map((j) => [j.file.name, j.probe])).toEqual([['b.mts', PROBE]])
  })

  it('never probes a file that is converting', async () => {
    add('a.mts', 'b.mts')
    app.queue.getState().updateJob(jobs()[0]!.id, { status: 'converting' })
    await visit()
    expect(probed()).toEqual(['b.mts'])
  })

  it('is joined, not repeated, by the run', async () => {
    add('a.mts')
    await visit()
    const run = app.scheduler.startRun(
      'video',
      app.runner.mediaRunner(() => DEFAULT_VIDEO_SETTINGS),
    )
    await flush()
    engine().probes[0]!.answer()
    expect(await run).toEqual({ done: 1, failed: 0, cancelled: 0 })
    expect(probed()).toEqual(['a.mts'])
  })
})

describe('the runner', () => {
  const convert = async (settings: Partial<VideoSettings> = {}) => {
    const run = app.scheduler.startRun(
      'video',
      app.runner.mediaRunner(() => ({ ...DEFAULT_VIDEO_SETTINGS, ...settings })),
    )
    await run
    return jobs()[0]!
  }
  const withProbe = () => {
    add('a.mts')
    app.queue.getState().updateJob(jobs()[0]!.id, { probe: PROBE })
  }
  const fake = async (onRun: FakeEngine['onRun']) => {
    await app.media.loadEngine()
    engine().onRun = onRun
  }

  it('probes a file that has not been looked into, and names the output', async () => {
    add('a.mts')
    await app.media.loadEngine()
    const run = app.scheduler.startRun(
      'video',
      app.runner.mediaRunner(() => DEFAULT_VIDEO_SETTINGS),
    )
    await flush()
    engine().probes[0]!.answer()
    await run
    expect(jobs()[0]).toMatchObject({ status: 'done', probe: PROBE, note: undefined })
    expect(jobs()[0]!.output!.name).toBe('a.mp4')
    expect(engine().runs[0]!.duration).toBe(3)
  })

  it('keeps re-encodes to one thread in safer mode, and only those', async () => {
    const { setSaferMode } = await import('../../src/features/media/saferMode')
    withProbe()
    await fake(async () => new Blob(['out']))
    for (const [safer, preset] of [
      [false, '720p'],
      [true, '720p'],
      [true, 'fast'],
    ] as const) {
      setSaferMode(safer)
      app.scheduler.resetJobs('video')
      await convert({ preset })
    }
    setSaferMode(false)
    // Without a page open, each run gets an engine of its own.
    expect(engines.flatMap((e) => e.runs).map((r) => r.singleThread)).toEqual([false, true, false])
  })

  it('says how large the file is when memory runs out, keeping the log', async () => {
    withProbe()
    await fake(async () => {
      throw new ConversionError(OUT_OF_MEMORY, 'the log')
    })
    expect((await convert()).error).toEqual({
      message: 'This 1 B clip may be too large for this browser.',
      log: 'the log',
    })
  })

  /** The trial copy comes out with `copied` for a picture. */
  async function cut(copied: 'none' | 'empty' | 'good', format: 'mp4' | 'mkv' = 'mp4') {
    withProbe()
    const percents: number[] = []
    await fake(async (request, { onProgress }) => {
      onProgress(50)
      percents.push(engine().runs.length)
      // The one frame that MKV's empty track can't give.
      if (copied === 'empty' && request.args.at(-1) === '/out/output.gif')
        throw new ConversionError(UNREADABLE)
      return new Blob(['out'])
    })
    const run = convert({ format, trim: { start: 1, end: null } })
    await flush()
    engine().probes[0]!.answer(copied === 'none' ? { ...PROBE, video: null } : PROBE)
    return { job: await run, runs: engine().runs.map((r) => r.args) }
  }

  it.each([
    ['none', 'mp4'],
    ['empty', 'mkv'],
  ] as const)('re-encodes a cut whose picture is %s (%s)', async (copied, format) => {
    const { job, runs } = await cut(copied, format)
    expect(job.status).toBe('done')
    expect(job.note).toBe("Re-encoded, because this clip can't be cut without it.")
    expect(runs[0]).toContain('copy')
    expect(runs.at(-1)).toContain('libx264')
  })

  it('keeps a cut that still has its picture', async () => {
    const { job, runs } = await cut('good')
    expect(job).toMatchObject({ status: 'done', note: undefined })
    expect(runs.filter((args) => args.includes('libx264'))).toEqual([])
    expect(runs).toHaveLength(2)
  })
})

it('says which mode the engine is in, and nothing otherwise', () => {
  const { trayText } = app.media
  expect(trayText({ state: 'ready', mode: 'mt' })).toBe('Fast mode')
  expect(trayText({ state: 'ready', mode: 'st' })).toBe('Slow mode')
  const quiet: EngineStatus[] = [
    { state: 'idle' },
    { state: 'downloading', loaded: 1, total: 2, downloadMB: 9 },
    { state: 'starting' },
    { state: 'failed', message: 'm', log: '' },
  ]
  expect(quiet.map(trayText)).toEqual([undefined, undefined, undefined, undefined])
})
