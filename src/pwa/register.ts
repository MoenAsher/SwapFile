import type { WorkerMessage } from './messages'

/** How often, at most, coming back to the page looks for a new version. */
const CHECK_EVERY = 60 * 60 * 1000

/** Registers the service worker, in builds only, and offers new versions. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  // After the page has loaded, so that the downloads don't compete with it.
  const begin = () => void register().catch(() => {})
  if (document.readyState === 'complete') begin()
  else window.addEventListener('load', begin, { once: true })
}

async function register(): Promise<void> {
  const container = navigator.serviceWorker
  keepLoadedEngines(container)
  const registration = await container.register('/sw.js')
  let checkedAt = Date.now()

  /** A waiting worker is an update only when another one is in charge. */
  const offer = () => {
    if (!registration.waiting || !container.controller) return
    void import('./update-offer').then(({ offerUpdate }) => offerUpdate(registration))
  }
  const follow = (worker: ServiceWorker | null) =>
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') offer()
    })

  offer()
  follow(registration.installing)
  registration.addEventListener('updatefound', () => follow(registration.installing))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - checkedAt < CHECK_EVERY) return
    checkedAt = Date.now()
    registration.update().catch(() => {})
  })
}

/** Tells the worker, once it is in charge, what this page loaded so far. It picks the engines. */
function keepLoadedEngines(container: ServiceWorkerContainer) {
  const send = () => {
    const urls = performance.getEntriesByType('resource').map((entry) => entry.name)
    const message: WorkerMessage = { type: 'keep-engines', urls }
    container.controller?.postMessage(message)
  }
  if (container.controller) send()
  else container.addEventListener('controllerchange', send, { once: true })
}
