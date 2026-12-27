/// <reference lib="webworker" />
// The service worker. Our own code: the build only fills in the list of files.
import type { WorkerMessage } from './messages'
import { putSharedFiles } from './sharedFiles'
import { createWorker, type Listed } from './sw-worker'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Listed[] }

const worker = createWorker(self.__WB_MANIFEST, {
  caches: self.caches,
  fetch: (request, init) => self.fetch(request, init),
  origin: self.location.origin,
  store: putSharedFiles,
})

self.addEventListener('install', (event) => event.waitUntil(worker.install()))

// A first install has no page to wait for, so it takes charge of the open ones. An update only
// gets this far once a page has asked for it, or every page is closed.
self.addEventListener('activate', (event) =>
  event.waitUntil(worker.activate().finally(() => self.clients.claim())),
)

self.addEventListener('fetch', (event) => {
  const response = worker.respond(event.request, (work) => event.waitUntil(work))
  if (response) event.respondWith(response)
})

self.addEventListener('message', (event) => {
  const message = event.data as WorkerMessage
  if (message.type === 'activate') void self.skipWaiting()
  if (message.type === 'keep-engines') event.waitUntil(worker.keep(message.urls))
})
