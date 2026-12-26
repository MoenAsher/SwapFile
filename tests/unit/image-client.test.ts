import { describe, expect, it, vi } from 'vitest'
import { createImageEngine, type Runner } from '../../src/engines/image/client'
import type { Reply } from '../../src/engines/image/convert'
import { DEFAULT_IMAGE_SETTINGS } from '../../src/engines/image/types'
import { ConversionError, UNREADABLE } from '../../src/lib/errors'

const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'a.jpg')
const done: Reply = { ok: true, result: { blob: new Blob(['x']), width: 1, height: 1 } }

function fakeWorker() {
  let reply!: (r: Reply) => void
  let crash!: (e: Error) => void
  const crashed = new Promise<never>((_resolve, reject) => (crash = reject))
  crashed.catch(() => {})
  const runner = {
    convert: vi.fn(() => new Promise<Reply>((resolve) => (reply = resolve))),
    crashed,
    terminate: vi.fn(),
  } satisfies Runner
  return { runner, reply: (r: Reply) => reply(r), crash: (e: Error) => crash(e) }
}

function setup(cores = 2) {
  const workers: ReturnType<typeof fakeWorker>[] = []
  const engine = createImageEngine({
    offscreen: true,
    cores,
    createWorker: () => {
      const worker = fakeWorker()
      workers.push(worker)
      return worker.runner
    },
  })
  const convert = (signal?: AbortSignal) => engine.convert(file, DEFAULT_IMAGE_SETTINGS, signal)
  /** Waits until a job has reached its worker. */
  const started = (worker: number, calls = 1) =>
    vi.waitFor(() => expect(workers[worker]?.runner.convert).toHaveBeenCalledTimes(calls))
  return { engine, workers, convert, started }
}

describe('image engine client', () => {
  it('runs at most four at once, and one without OffscreenCanvas', () => {
    expect(setup(16).engine.concurrency).toBe(4)
    expect(setup(2).engine.concurrency).toBe(2)
    expect(createImageEngine({ offscreen: false, cores: 8 }).concurrency).toBe(1)
  })

  it('starts workers on first use and reuses them', async () => {
    const { workers, convert, started } = setup()
    expect(workers).toHaveLength(0)
    for (const call of [1, 2]) {
      const job = convert()
      await started(0, call)
      workers[0]!.reply(done)
      await expect(job).resolves.toMatchObject({ width: 1 })
    }
    expect(workers).toHaveLength(1)
  })

  it('holds extra jobs until a worker is free', async () => {
    const { workers, convert, started } = setup(1)
    const first = convert()
    const second = convert()
    await started(0)
    workers[0]!.reply(done)
    await first
    await started(0, 2)
    workers[0]!.reply(done)
    await second
    expect(workers).toHaveLength(1)
  })

  it('terminates the worker of an aborted job and replaces it later', async () => {
    const { workers, convert, started } = setup(1)
    const controller = new AbortController()
    const job = convert(controller.signal)
    await started(0)
    controller.abort()
    await expect(job).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers[0]!.runner.terminate).toHaveBeenCalled()
    expect(workers).toHaveLength(1)

    const next = convert()
    await started(1)
    workers[1]!.reply(done)
    await next
  })

  it('lets a waiting job be aborted without losing the slot', async () => {
    const { workers, convert, started } = setup(1)
    const controller = new AbortController()
    const first = convert()
    const second = convert(controller.signal)
    const third = convert()
    await started(0)
    controller.abort()
    await expect(second).rejects.toMatchObject({ name: 'AbortError' })
    workers[0]!.reply(done)
    await first
    await started(0, 2)
    workers[0]!.reply(done)
    await third
  })

  it('rejects the job of a crashed worker and carries on', async () => {
    const { workers, convert, started } = setup(1)
    const job = convert()
    await started(0)
    workers[0]!.crash(new Error('out of memory'))
    await expect(job).rejects.toBeInstanceOf(ConversionError)
    expect(workers[0]!.runner.terminate).toHaveBeenCalled()
    const next = convert()
    await started(1)
    workers[1]!.reply(done)
    await next
  })

  it('rebuilds the error a worker reports', async () => {
    const { workers, convert, started } = setup()
    const job = convert()
    await started(0)
    workers[0]!.reply({ ok: false, message: UNREADABLE, log: 'bad header' })
    const error = await job.catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConversionError)
    expect(error).toMatchObject({ message: UNREADABLE, log: 'bad header' })
  })

  it('rasterises an SVG whose tag comes after the first 1024 bytes', async () => {
    const worker = fakeWorker()
    const bitmap = { close() {} } as ImageBitmap
    const rasterise = vi.fn(async () => bitmap)
    const engine = createImageEngine({
      offscreen: true,
      createWorker: () => worker.runner,
      rasterise,
    })
    const text = `<!--${'x'.repeat(1200)}--><svg xmlns="http://www.w3.org/2000/svg"/>`
    const job = engine.convert(new File([text], 'logo.svg'), DEFAULT_IMAGE_SETTINGS)
    await vi.waitFor(() => expect(worker.runner.convert).toHaveBeenCalled())
    expect(rasterise).toHaveBeenCalledWith(expect.any(File), null)
    worker.reply(done)
    await job
  })

  it('rejects running, waiting and later jobs once disposed', async () => {
    const { engine, workers, convert, started } = setup(1)
    const running = convert()
    const waiting = convert()
    await started(0)
    engine.dispose()
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
    await expect(convert()).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers[0]!.runner.terminate).toHaveBeenCalled()
  })
})
