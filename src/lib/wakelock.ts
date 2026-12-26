/**
 * Keeps the screen awake until the returned function is called. Does nothing where the browser
 * lacks wake locks or refuses one.
 */
export function holdWakeLock(): () => void {
  let held = true
  let lock: WakeLockSentinel | undefined

  const request = async () => {
    try {
      const next = await navigator.wakeLock.request('screen')
      if (!held) return await next.release()
      void lock?.release()
      lock = next
    } catch {
      // Refused (low battery, hidden page) or unsupported: the conversion carries on.
    }
  }
  // The browser drops the lock when the page is hidden.
  const onVisibility = () => {
    if (document.visibilityState === 'visible') void request()
  }

  document.addEventListener('visibilitychange', onVisibility)
  void request()
  return () => {
    held = false
    document.removeEventListener('visibilitychange', onVisibility)
    void lock?.release()
    lock = undefined
  }
}
