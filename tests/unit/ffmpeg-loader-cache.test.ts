import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createLoader, type FFmpegCore, type LoaderDeps } from '../../src/engines/ffmpeg/loader'
import type { EngineStatus } from '../../src/engines/ffmpeg/types'

vi.mock('../../src/config', () => ({
  FFMPEG_CORE_VERSION: 'test',
  ffmpegCore: () => {
    const part = (file: string) => ({
      file,
      sha256: createHash('sha256').update(file).digest('hex'),
      bytes: file.length,
    })
    return {
      baseUrl: 'https://cdn.test/',
      downloadMB: 1,
      js: part('core.js'),
      wasm: part('core.wasm'),
    }
  },
}))

const JS = 'https://cdn.test/core.js'
const WASM = 'https://cdn.test/core.wasm'

function fakeCache(entries: Record<string, string> = {}, full = false) {
  const stored = new Map(Object.entries(entries))
  const cache = {
    match: async (url: RequestInfo | URL) => {
      const body = stored.get(String(url))
      return body === undefined ? undefined : new Response(body)
    },
    put: async (url: RequestInfo | URL, response: Response) => {
      if (full) throw new DOMException('Full.', 'QuotaExceededError')
      stored.set(String(url), await response.text())
    },
    delete: async (url: RequestInfo | URL) => stored.delete(String(url)),
  }
  return { stored, open: async () => cache }
}

async function load(cache: LoaderDeps['cache']) {
  const downloaded: string[] = []
  const states: EngineStatus['state'][] = []
  const loader = createLoader({
    createFFmpeg: () => ({ load: async () => true, terminate: () => {} }) as unknown as FFmpegCore,
    workerUrl: 'worker.js',
    fetch: async (url) => {
      downloaded.push(url)
      return new Response(url.slice(url.lastIndexOf('/') + 1))
    },
    cache,
    isolated: () => false,
    storage: () => ({ getItem: () => null, setItem: () => {} }),
  })
  loader.subscribe((status) => states.push(status.state))
  await loader.load()
  loader.dispose()
  return { downloaded, states }
}

describe('the stored core', () => {
  it('is stored once it has passed its check', async () => {
    const cache = fakeCache()
    expect((await load(cache.open)).downloaded).toEqual([JS, WASM])
    await vi.waitFor(() =>
      expect(Object.fromEntries(cache.stored)).toEqual({ [JS]: 'core.js', [WASM]: 'core.wasm' }),
    )
  })

  it('is used before the network, with no download shown', async () => {
    const cache = fakeCache({ [JS]: 'core.js', [WASM]: 'core.wasm' })
    const { downloaded, states } = await load(cache.open)
    expect(downloaded).toEqual([])
    expect(states).not.toContain('downloading')
  })

  it('is replaced when it is damaged', async () => {
    const cache = fakeCache({ [JS]: 'core.js', [WASM]: 'damaged' })
    expect((await load(cache.open)).downloaded).toEqual([WASM])
    await vi.waitFor(() => expect(cache.stored.get(WASM)).toBe('core.wasm'))
  })

  it('never stops a load when storage is full or blocked', async () => {
    expect((await load(fakeCache({}, true).open)).downloaded).toEqual([JS, WASM])
    const blocked = () => Promise.reject(new DOMException('Blocked.', 'SecurityError'))
    expect((await load(blocked)).downloaded).toEqual([JS, WASM])
  })

  it('is given up on when storage never answers', async () => {
    vi.useFakeTimers()
    const never = () => new Promise<never>(() => {})
    const loading = load(never)
    // One limit for each of the two files.
    await vi.advanceTimersByTimeAsync(10_000)
    await vi.advanceTimersByTimeAsync(10_000)
    expect((await loading).downloaded).toEqual([JS, WASM])
    vi.useRealTimers()
  })
})
