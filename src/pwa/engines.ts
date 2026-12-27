// The pages' side of the engine cache.
import { clearSharedFiles } from './sharedFiles'
import { ENGINE_CACHE, hasEngine, type EngineId } from './caches'

/** Which engines are on this device. Empty where Cache Storage is missing or blocked. */
export async function cachedEngines(): Promise<Set<EngineId>> {
  const ids: EngineId[] = ['ffmpeg-mt', 'ffmpeg-st', 'heic', 'avif', 'pdf']
  try {
    if (!(await caches.has(ENGINE_CACHE))) return new Set()
    const urls = (await (await caches.open(ENGINE_CACHE)).keys()).map((request) => request.url)
    return new Set(ids.filter((id) => hasEngine(id, urls)))
  } catch {
    return new Set()
  }
}

/** Removes the engines, and any files shared with the app that were never opened. */
export async function clearEngines(): Promise<void> {
  await Promise.all([caches.delete(ENGINE_CACHE), clearSharedFiles()])
}
