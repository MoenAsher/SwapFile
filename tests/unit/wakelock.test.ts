// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { holdWakeLock } from '../../src/lib/wakelock'

const flush = () => new Promise((r) => setTimeout(r))
const sentinel = () => ({ release: vi.fn(async () => {}) })
const becomeVisible = () => document.dispatchEvent(new Event('visibilitychange'))

afterEach(() => vi.unstubAllGlobals())

describe('holdWakeLock', () => {
  it('requests again when the page is visible, and stops once released', async () => {
    const first = sentinel()
    const second = sentinel()
    const request = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    vi.stubGlobal('navigator', { wakeLock: { request } })
    const release = holdWakeLock()
    await flush()
    becomeVisible()
    await flush()
    expect(request).toHaveBeenCalledTimes(2)
    release()
    expect(second.release).toHaveBeenCalled()
    becomeVisible()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('releases a lock that arrives after it is no longer wanted', async () => {
    const late = sentinel()
    vi.stubGlobal('navigator', { wakeLock: { request: vi.fn(async () => late) } })
    holdWakeLock()()
    await flush()
    expect(late.release).toHaveBeenCalled()
  })

  it('ignores refusal and lack of support', async () => {
    vi.stubGlobal('navigator', { wakeLock: { request: vi.fn().mockRejectedValue(new Error()) } })
    holdWakeLock()()
    vi.stubGlobal('navigator', {})
    holdWakeLock()()
    await flush()
  })
})
