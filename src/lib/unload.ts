/** Held by every tab that is converting, so that one tab can tell about the others. */
const LOCK = 'swapfile-busy'
let busyHere = 0

/** Asks before the page is closed or reloaded, until the returned function is called. */
export function warnOnUnload(): () => void {
  const warn = (event: BeforeUnloadEvent) => {
    event.preventDefault()
    // Older Chrome and Safari only prompt when this is set.
    event.returnValue = ''
  }
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  busyHere++
  navigator.locks?.request(LOCK, { mode: 'shared' }, () => held).catch(() => {})
  window.addEventListener('beforeunload', warn)
  return () => {
    busyHere--
    release()
    window.removeEventListener('beforeunload', warn)
  }
}

/** Whether anything is being converted, in this tab or, where the browser can tell, in another. */
export async function isConverting(): Promise<boolean> {
  if (busyHere > 0) return true
  if (!navigator.locks) return false
  try {
    return await navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => lock === null)
  } catch {
    return false
  }
}
