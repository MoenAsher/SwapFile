/** Asks before the page is closed or reloaded, until the returned function is called. */
export function warnOnUnload(): () => void {
  const warn = (event: BeforeUnloadEvent) => {
    event.preventDefault()
    // Older Chrome and Safari only prompt when this is set.
    event.returnValue = ''
  }
  window.addEventListener('beforeunload', warn)
  return () => window.removeEventListener('beforeunload', warn)
}
