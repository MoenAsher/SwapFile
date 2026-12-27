import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import worker, * as script from '../../worker/index'

const page = new Response('the app')
const assets = () => ({ ASSETS: { fetch: vi.fn(async () => page) } })

/** A share whose body can't be looked at in any way without failing the test. */
function share(path = '/share') {
  const request = new Request(`https://example.com${path}`, { method: 'POST', body: 'private' })
  const read: string[] = []
  const guarded = new Proxy(request, {
    get(target, key) {
      const name = String(key)
      if (/^(body|text|json|blob|bytes|formData|arrayBuffer|clone)$/.test(name)) read.push(name)
      const value = Reflect.get(target, key, target) as unknown
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  return { request, guarded, read }
}

it('turns a share away at once without reading, logging or passing it on', async () => {
  const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m))
  const env = assets()
  const { request, guarded, read } = share()
  const response = worker.fetch(guarded, env)
  // Not a promise: it waits for nothing.
  expect(response).toBeInstanceOf(Response)
  expect((response as Response).status).toBe(303)
  expect((response as Response).headers.get('Location')).toBe('/share?reopen=1')
  expect((response as Response).body).toBeNull()
  expect(read).toEqual([])
  expect(request.bodyUsed).toBe(false)
  expect(env.ASSETS.fetch).not.toHaveBeenCalled()
  for (const log of logs) expect(log).not.toHaveBeenCalled()
})

it('leaves everything else to the static files', async () => {
  const env = assets()
  for (const path of ['/share', '/share?reopen=1', '/video'])
    expect(await worker.fetch(new Request(`https://example.com${path}`), env)).toBe(page)
  expect(await worker.fetch(share('/video').request, env)).toBe(page)
})

it('is set up to run for /share alone and to record nothing', () => {
  const config = readFileSync('wrangler.jsonc', 'utf8')
  expect(config).toContain('"run_worker_first": ["/share"]')
  expect(config).toContain('"observability": { "enabled": false')
  expect(config).toContain('"logpush": false')
})

it('exports nothing but the handler, since the runtime refuses to start with a constant', () => {
  expect(Object.keys(script)).toEqual(['default'])
})
