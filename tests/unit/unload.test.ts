// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { isConverting, warnOnUnload } from '../../src/lib/unload'

afterEach(() => vi.unstubAllGlobals())

const leave = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

it('warns only until released', () => {
  const release = warnOnUnload()
  expect(leave()).toBe(true)
  release()
  expect(leave()).toBe(false)
})

it('knows about a conversion in this tab until every one is over', async () => {
  const releases = [warnOnUnload(), warnOnUnload()]
  expect(await isConverting()).toBe(true)
  releases[0]!()
  expect(await isConverting()).toBe(true)
  releases[1]!()
  expect(await isConverting()).toBe(false)
})

it.each([
  [null, true],
  [{}, false],
])('asks the lock about other tabs: %o', async (lock, expected) => {
  const request = async (_name: string, _options: object, held: (lock: unknown) => unknown) =>
    held(lock)
  vi.stubGlobal('navigator', { locks: { request } })
  expect(await isConverting()).toBe(expected)
})
