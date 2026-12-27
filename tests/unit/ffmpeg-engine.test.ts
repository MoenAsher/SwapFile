import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFfmpegEngine, OUT_OF_MEMORY, STALLED } from '../../src/engines/ffmpeg/client'
import { NOT_DOWNLOADED, type FFmpegCore, type LoaderDeps } from '../../src/engines/ffmpeg/loader'
import type { EngineStatus } from '../../src/engines/ffmpeg/types'
import { ConversionError, UNREADABLE } from '../../src/lib/errors'
import { startRun } from '../../src/queue/scheduler'
import { useQueue } from '../../src/queue/store'

vi.mock('../../src/config', () => ({
  FFMPEG_CORE_VERSION: 'test',
  ffmpegCore: (mode: string) => {
    const part = (file: string) => {
      const text = `${mode}/${file}`
      const sha256 = createHash('sha256').update(text).digest('hex')
      return { file, sha256, bytes: text.length }
    }
    return {
      baseUrl: `https://cdn.test/${mode}/`,
      downloadMB: 1,
      js: part('core.js'),
      wasm: part('core.wasm'),
    }
  },
}))

// These need a page.
vi.mock('../../src/lib/wakelock', () => ({ holdWakeLock: () => () => {} }))
vi.mock('../../src/lib/unload', () => ({ warnOnUnload: () => () => {} }))

const JSON_OUTPUT = JSON.stringify({
  format: { format_name: 'mpegts', duration: '10' },
  streams: [{ index: 0, codec_type: 'video', codec_name: 'h264', width: 2, height: 2 }],
})

type Exec = (core: FakeCore, args: string[]) => Promise<number>
const succeed: Exec = async () => 0
const hang: Exec = () => new Promise(() => {})
const describeFile = async (core: FakeCore) => {
  core.log(JSON_OUTPUT, 'stdout')
  return 0
}

class FakeCore {
  mode = ''
  terminated = false
  calls: string[] = []
  private listeners: Record<string, Set<(data: never) => void>> = {}
  private unread = true
  constructor(private readonly world: World) {}

  emit(event: 'log' | 'progress', data: object) {
    this.listeners[event]?.forEach((listener) => listener(data as never))
  }
  log(message: string, type = 'stderr') {
    this.emit('log', { type, message })
  }
  on = (event: string, listener: (data: never) => void) => {
    ;(this.listeners[event] ??= new Set()).add(listener)
  }
  off = (event: string, listener: (data: never) => void) => {
    this.listeners[event]?.delete(listener)
  }
  load = async ({ coreURL }: { coreURL: string }) => {
    this.mode = (await (await fetch(coreURL)).text()).split('/')[0]!
    if (this.mode === 'mt') await this.world.startMt()
    return true
  }
  private call(name: string) {
    if (this.terminated) throw new Error('called FFmpeg.terminate()')
    this.calls.push(name)
  }
  exec = async (args: string[]) => {
    this.call('exec')
    this.world.commands.push(args)
    this.unread = true
    return this.world.exec(this, args)
  }
  ffprobe = async () => {
    this.call('ffprobe')
    return this.world.ffprobe(this)
  }
  createDir = async () => true
  mount = async () => {
    this.call('mount')
    return this.world.canMount
  }
  unmount = async () => {
    this.call('unmount')
    return true
  }
  writeFile = async () => {
    this.call('writeFile')
    return true
  }
  deleteFile = async (path: string) => {
    this.call(`delete ${path}`)
    return true
  }
  open = async () => 1
  read = async () => {
    const chunk = new Uint8Array(this.unread ? 3 : 0)
    this.unread = false
    return chunk
  }
  close = async () => true
  terminate = () => {
    this.terminated = true
  }
}

interface World {
  cores: FakeCore[]
  commands: string[][]
  fetched: string[]
  stored: Map<string, string>
  statuses: EngineStatus[]
  canMount: boolean
  exec: Exec
  ffprobe: (core: FakeCore) => Promise<number>
  startMt(): Promise<void>
}

function setup(deps: Partial<LoaderDeps> = {}, stored = new Map<string, string>()) {
  const world: World = {
    cores: [],
    commands: [],
    fetched: [],
    stored,
    statuses: [],
    canMount: true,
    exec: succeed,
    ffprobe: describeFile,
    startMt: async () => {},
  }
  const download = async (url: string) => {
    world.fetched.push(url)
    return new Response(new URL(url).pathname.slice(1))
  }
  const engine = createFfmpegEngine({
    createFFmpeg: () => {
      const core = new FakeCore(world)
      world.cores.push(core)
      return core as unknown as FFmpegCore
    },
    workerUrl: '/worker.js',
    fetch: download,
    isolated: () => true,
    storage: () => ({
      getItem: (key) => world.stored.get(key) ?? null,
      setItem: (key, value) => void world.stored.set(key, value),
    }),
    ...deps,
  })
  engine.subscribe((status) => world.statuses.push(status))
  return { engine, world, download }
}

const file = new File(['x'], 'clip.mts')
const run = (
  engine: ReturnType<typeof setup>['engine'],
  signal = new AbortController().signal,
  onProgress: (percent: number) => void = () => {},
) =>
  engine.run(
    { file, args: ['-i', '/in/input', '/out/output.mp4'], duration: 10 },
    { signal, onProgress },
  )
const failureOf = (promise: Promise<unknown>) =>
  promise.then(
    () => expect.unreachable(),
    (error: ConversionError) => error,
  )
const until = (condition: () => boolean) => vi.waitFor(() => expect(condition()).toBe(true))

afterEach(() => vi.useRealTimers())

describe('loading', () => {
  it('uses threads when the page is isolated', async () => {
    const { engine, world } = setup()
    await engine.load()
    expect(engine.status()).toEqual({ state: 'ready', mode: 'mt' })
    expect(world.statuses.map((s) => s.state)).toContain('downloading')
    expect(world.statuses.find((s) => s.state === 'starting')).toBeDefined()
    expect(world.fetched.every((url) => url.includes('/mt/'))).toBe(true)
  })

  it('uses one thread when it is not', async () => {
    const { engine } = setup({ isolated: () => false })
    await engine.load()
    expect(engine.status()).toEqual({ state: 'ready', mode: 'st' })
  })

  it('falls back after 15 seconds, and remembers it', async () => {
    const stored = new Map<string, string>()
    const first = setup({}, stored)
    let started = false
    first.world.startMt = () => {
      started = true
      return new Promise(() => {})
    }
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const loading = first.engine.load()
    while (!started) await new Promise((resolve) => setImmediate(resolve))
    await vi.advanceTimersByTimeAsync(14_999)
    expect(first.world.cores).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await loading
    vi.useRealTimers()
    expect(first.engine.status()).toEqual({ state: 'ready', mode: 'st' })
    expect(first.world.cores[0]!.terminated).toBe(true)

    const second = setup({}, stored)
    await second.engine.load()
    expect(second.engine.status()).toEqual({ state: 'ready', mode: 'st' })
    expect(second.world.fetched.some((url) => url.includes('/mt/'))).toBe(false)
  })

  it('falls back when threads fail, even if storage throws', async () => {
    const { engine, world } = setup({
      storage: () => {
        throw new Error('blocked')
      },
    })
    world.startMt = () => Promise.reject(new Error('no threads'))
    await engine.load()
    expect(engine.status()).toEqual({ state: 'ready', mode: 'st' })
  })

  it.each([
    ['a failed download', () => Promise.reject(new TypeError('offline'))],
    ['a wrong hash', async () => new Response('tampered')],
    ['a missing file', async () => new Response('no', { status: 404 })],
  ])('reports %s, without falling back or remembering it', async (_name, broken) => {
    let working = false
    const { engine, world, download } = setup({
      fetch: (url) => (working ? download(url) : broken()),
    })
    const error = await failureOf(engine.load())
    expect(error).toBeInstanceOf(ConversionError)
    expect(error.message).toBe(NOT_DOWNLOADED)
    expect(engine.status()).toMatchObject({ state: 'failed', message: NOT_DOWNLOADED })
    expect(world.cores).toHaveLength(0)
    expect(world.stored.size).toBe(0)
    await expect(engine.probe(file)).rejects.toThrow(NOT_DOWNLOADED)

    working = true
    await engine.load()
    expect(engine.status()).toEqual({ state: 'ready', mode: 'mt' })
  })

  it('does not download again after a cancel', async () => {
    const { engine, world } = setup()
    world.exec = hang
    const cancel = new AbortController()
    const running = run(engine, cancel.signal)
    await until(() => world.commands.length === 1)
    cancel.abort()
    await expect(running).rejects.toThrow('cancelled')
    await engine.load()
    expect(world.fetched).toHaveLength(2)
  })

  it('switches to one thread for a run that asks, and back for the next that does not', async () => {
    const { engine, world } = setup()
    const encode = (singleThread?: boolean) =>
      engine.run(
        { file, args: ['/out/output.mp4'], duration: 10, singleThread },
        { signal: new AbortController().signal, onProgress: () => {} },
      )
    const modes = () => world.cores.map((c) => c.mode)
    await engine.probe(file)
    await encode()
    expect(modes()).toEqual(['mt'])
    await encode(true)
    await encode(true)
    // A probe makes do with whichever core is running.
    await engine.probe(file)
    await engine.load()
    expect(modes()).toEqual(['mt', 'st'])
    expect(world.cores[0]!.terminated).toBe(true)
    expect(engine.status()).toEqual({ state: 'ready', mode: 'st' })
    await encode()
    expect(modes()).toEqual(['mt', 'st', 'mt'])
    // Each core was downloaded once.
    expect(world.fetched).toHaveLength(4)
    // Being asked for isn't the same as threads having failed.
    expect(world.stored.size).toBe(0)
  })

  it('stays on one thread where threads cannot be used', async () => {
    const { engine, world } = setup({ isolated: () => false })
    await engine.probe(file)
    await run(engine)
    expect(world.cores.map((c) => c.mode)).toEqual(['st'])
  })

  it('lets a probe be cancelled while loading', async () => {
    const { engine, world } = setup()
    let finish = () => {}
    world.startMt = () => new Promise<void>((resolve) => (finish = resolve))
    const cancel = new AbortController()
    const probing = engine.probe(file, cancel.signal)
    await until(() => engine.status().state === 'starting')
    cancel.abort()
    await expect(probing).rejects.toMatchObject({ name: 'AbortError' })
    finish()
    await expect(engine.probe(file)).resolves.toMatchObject({ container: 'mpegts' })
    expect(world.cores).toHaveLength(1)
  })

  it('lets a probe be cancelled while it is reading, and answers the next one', async () => {
    const { engine, world } = setup()
    world.ffprobe = () => new Promise(() => {})
    const cancel = new AbortController()
    const probing = engine.probe(file, cancel.signal)
    await vi.waitFor(() => expect(world.cores[0]?.calls).toContain('ffprobe'))
    cancel.abort()
    await expect(probing).rejects.toMatchObject({ name: 'AbortError' })
    world.ffprobe = describeFile
    expect((await engine.probe(file)).video?.codec).toBe('h264')
    expect(world.cores[0]?.terminated).toBe(true)
  })

  it('accepts what core 0.12 does after commands that went well', async () => {
    const { engine, world } = setup()
    world.ffprobe = async (core) => {
      await describeFile(core)
      core.log('Aborted()')
      return -1
    }
    world.exec = async (core) => {
      core.log('Aborted()')
      return 0
    }
    expect((await engine.probe(file)).video?.codec).toBe('h264')
    expect((await run(engine)).size).toBe(3)
    expect(world.cores).toHaveLength(1)
  })

  it('never starts work for a signal that was already aborted', async () => {
    const { engine, world } = setup()
    const signal = AbortSignal.abort()
    await expect(engine.probe(file, signal)).rejects.toMatchObject({ name: 'AbortError' })
    await expect(run(engine, signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(world.cores).toHaveLength(0)
  })
})

describe('running', () => {
  it('reports progress that never goes back, and tidies up', async () => {
    const { engine, world } = setup()
    world.exec = async (core) => {
      core.emit('progress', { time: 5e6 })
      core.emit('progress', { time: 2e6 })
      core.log('frame= 1 time=00:00:09.00\rframe= 2 time=00:00:09.50')
      core.emit('progress', { time: 8e6 })
      return 0
    }
    const seen: number[] = []
    const output = await run(engine, undefined, (p) => seen.push(p))
    expect(seen).toEqual([50, 80])
    expect(output.type).toBe('video/mp4')
    expect(output.size).toBe(3)
    expect(world.cores[0]!.calls).toEqual(['mount', 'exec', 'delete /out/output.mp4', 'unmount'])
    expect(engine.mountsInputs()).toBe(true)
  })

  it('copies the input when it cannot be mounted', async () => {
    const { engine, world } = setup()
    world.canMount = false
    await run(engine)
    expect(world.cores[0]!.calls).toContain('writeFile')
    expect(world.cores[0]!.calls.at(-1)).toBe('delete /in/input')
    expect(engine.mountsInputs()).toBe(false)
  })

  it('tidies up after a failure, and the next run works', async () => {
    const { engine, world } = setup()
    world.exec = async (core) => {
      for (let i = 0; i < 100; i++) core.log(`line ${i}`)
      return 1
    }
    const error = await failureOf(run(engine))
    expect(error.message).toBe(UNREADABLE)
    expect(error.log.split('\n')).toHaveLength(40)
    expect(error.log).toContain('line 99')
    expect(world.cores[0]!.calls).toContain('unmount')
    world.exec = succeed
    await expect(run(engine)).resolves.toBeInstanceOf(Blob)
  })

  it.each<[string, Exec]>([
    ['a trap', () => Promise.reject(new Error('RuntimeError: memory access out of bounds'))],
    ['a dead worker', () => Promise.reject(new Error('ffmpeg worker failed'))],
    ['a failed allocation', () => Promise.reject(new RangeError('Array buffer allocation failed'))],
    ['an abort that leaves it waiting', (core) => (core.log('Aborted(OOM)'), hang(core, []))],
    [
      'running out inside ffmpeg',
      async (core) => (core.log('x264 [error]: malloc of size 9 failed'), 1),
    ],
    ['running out in a filter', async (core) => (core.log('Error: Out of memory'), 1)],
  ])('calls %s out of memory and starts again', async (_name, exec) => {
    const { engine, world } = setup()
    world.exec = exec
    const error = await failureOf(run(engine))
    expect(error.message).toBe(OUT_OF_MEMORY)
    expect(error.log).not.toBe('')
    expect(world.cores[0]!.terminated).toBe(true)
    expect(engine.status()).toEqual({ state: 'idle' })
    world.exec = succeed
    await expect(run(engine)).resolves.toBeInstanceOf(Blob)
    expect(world.cores).toHaveLength(2)
  })

  const turns = () => new Promise((resolve) => setImmediate(resolve))

  it('skips a file after three minutes of silence, and converts the next one', async () => {
    const { engine, world } = setup()
    world.exec = hang
    await engine.load()
    const names = ['stuck.mts', 'next.mts']
    useQueue.setState({ jobs: [] })
    useQueue.getState().addDetected(
      'video',
      names.map((name) => ({
        file: new File(['x'], name),
        detected: { kind: 'video', format: 'mts' },
      })),
    )
    const jobs = () => useQueue.getState().jobs
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const batch = startRun('video', async (job, ctx) => ({
      blob: await engine.run({ file: job.file, args: ['/out/output.mp4'], duration: 10 }, ctx),
      ext: 'mp4',
    }))
    while (!world.commands.length) await turns()

    // Each sign of life starts the three minutes again.
    await vi.advanceTimersByTimeAsync(170_000)
    world.cores[0]!.log('frame=1')
    await vi.advanceTimersByTimeAsync(170_000)
    world.cores[0]!.emit('progress', { time: 1e6, progress: 0.1 })
    await vi.advanceTimersByTimeAsync(179_999)
    expect(jobs()[0]!.status).toBe('converting')
    expect(world.cores[0]!.terminated).toBe(false)

    world.exec = succeed
    await vi.advanceTimersByTimeAsync(1)
    expect(await batch).toEqual({ done: 1, failed: 1, cancelled: 0 })
    expect(jobs().map((j) => [j.status, j.error?.message])).toEqual([
      ['failed', STALLED],
      ['done', undefined],
    ])
    expect(jobs()[0]!.error!.log).toContain('frame=1')
    expect(world.cores.map((c) => c.terminated)).toEqual([true, false])
    useQueue.setState({ jobs: [] })
  })

  it.each(['mount', 'read'] as const)('does not wait for ever for a %s', async (call) => {
    const { engine, world } = setup()
    await engine.load()
    let reached = false
    world.cores[0]![call] = () => {
      reached = true
      return new Promise<never>(() => {})
    }
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const failed = failureOf(run(engine))
    while (!reached) await turns()
    await vi.advanceTimersByTimeAsync(180_000)
    expect((await failed).message).toBe(STALLED)
    expect(world.cores[0]!.terminated).toBe(true)
  })

  it('cancels at once, and still answers the probe queued behind', async () => {
    const { engine, world } = setup()
    world.exec = hang
    const cancel = new AbortController()
    const running = run(engine, cancel.signal)
    const probing = engine.probe(file)
    await until(() => world.commands.length === 1)
    cancel.abort()
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    await expect(probing).resolves.toMatchObject({ video: { codec: 'h264' } })
    expect(world.cores[0]!.terminated).toBe(true)
    expect(world.cores[0]!.calls).not.toContain('unmount')
    expect(world.cores).toHaveLength(2)
  })

  it('drops a queued call that is cancelled, without touching the one running', async () => {
    const { engine, world } = setup()
    let finish = () => {}
    world.exec = () => new Promise((resolve) => (finish = () => resolve(0)))
    const running = run(engine)
    const cancel = new AbortController()
    const queued = run(engine, cancel.signal)
    await until(() => world.commands.length === 1)
    cancel.abort()
    await expect(queued).rejects.toMatchObject({ name: 'AbortError' })
    finish()
    await expect(running).resolves.toBeInstanceOf(Blob)
    expect(world.commands).toHaveLength(1)
    expect(world.cores[0]!.terminated).toBe(false)
  })

  it('rejects everything when disposed', async () => {
    const { engine, world } = setup()
    world.exec = hang
    const running = run(engine)
    await until(() => world.commands.length === 1)
    engine.dispose()
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    await expect(engine.probe(file)).rejects.toMatchObject({ name: 'AbortError' })
    await expect(engine.load()).rejects.toMatchObject({ name: 'AbortError' })
    expect(world.cores[0]!.terminated).toBe(true)
  })
})
