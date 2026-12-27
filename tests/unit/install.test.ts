import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140 Mobile'

function storage(): Storage {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage
}

let local: Storage
let standalone: boolean
let events: EventTarget

/** A fresh page load: new modules, and a new tab's sessionStorage unless it is a reload. */
async function load(userAgent = IPHONE, session = storage()) {
  vi.resetModules()
  events = new EventTarget()
  vi.stubGlobal('window', events)
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 5 })
  vi.stubGlobal('matchMedia', () => ({ matches: standalone }))
  vi.stubGlobal('localStorage', local)
  vi.stubGlobal('sessionStorage', session)
  const install = await import('../../src/pwa/install')
  const { showToast } = await import('../../src/components/toasts')
  install.watchInstall()
  const finish = () => showToast({ tone: 'info', title: 'Conversion complete', body: 'Ready.' })
  return { ...install, finish, hint: () => install.useInstall.getState().hint }
}

beforeEach(() => {
  vi.useFakeTimers()
  local = storage()
  standalone = false
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the iPhone hint', () => {
  it('comes on the second visit, and only once', async () => {
    expect((await load()).hint()).toBe(false)
    expect((await load()).hint()).toBe(true)
    expect((await load()).hint()).toBe(false)
  })

  it('does not count a reload as a visit', async () => {
    const session = storage()
    await load(IPHONE, session)
    expect((await load(IPHONE, session)).hint()).toBe(false)
  })

  it('comes after the first finished conversion, and stays dismissed', async () => {
    const page = await load()
    page.finish()
    expect(page.hint()).toBe(true)
    page.dismissHint()
    page.finish()
    expect(page.hint()).toBe(false)
  })

  it('never shows on Android or in the installed app', async () => {
    for (const userAgent of [ANDROID, IPHONE]) {
      standalone = userAgent === IPHONE
      await load(userAgent)
      const page = await load(userAgent)
      page.finish()
      expect(page.hint()).toBe(false)
    }
  })

  it('stays away when storage is blocked', async () => {
    local.getItem = () => {
      throw new Error('blocked')
    }
    const page = await load()
    page.finish()
    expect(page.hint()).toBe(false)
  })
})

describe('the install prompt', () => {
  it('is kept, and used once', async () => {
    const page = await load(ANDROID)
    const prompt = vi.fn(() => Promise.resolve())
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt })
    events.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    await page.install()
    await page.install()
    expect(prompt).toHaveBeenCalledOnce()
    expect(page.useInstall.getState().prompt).toBeNull()
  })

  it('knows when the app has been installed', async () => {
    const page = await load(ANDROID)
    events.dispatchEvent(new Event('appinstalled'))
    expect(page.useInstall.getState().installed).toBe(true)
  })
})
