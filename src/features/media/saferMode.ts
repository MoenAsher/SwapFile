import { create } from 'zustand'

const KEY = 'safer-re-encodes'

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) !== null
  } catch {
    return false
  }
}

const useStore = create<{ on: boolean }>()(() => ({ on: stored() }))

/** Whether re-encodes keep to one thread, which doesn't set off Safari's crash. Fast copies don't. */
export const saferMode = () => useStore.getState().on
export const useSaferMode = () => useStore((s) => s.on)

export function setSaferMode(on: boolean) {
  useStore.setState({ on })
  try {
    if (on) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch {
    // Then it only lasts until the page is closed.
  }
}

/** Safari, and every browser on an iPhone or iPad: they all run on the engine that crashes. */
export const isWebKit = ({ userAgent } = navigator) =>
  /AppleWebKit/.test(userAgent) && !/Chrome|Chromium|Android/.test(userAgent)
