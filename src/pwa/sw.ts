/// <reference lib="webworker" />
// The service worker. Our own code: the build only fills in the list of files.
declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: { url: string; revision: string | null }[]
}

const files = self.__WB_MANIFEST
self.addEventListener('install', () => void files)

export {}
