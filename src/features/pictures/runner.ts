import type { ImageSettings } from '../../engines/image/types'
import { ConversionError } from '../../lib/errors'
import type { Runner } from '../../queue/contracts'
import { loadEngine } from './engine'

export const NOT_LOADED = "The converter couldn't be loaded. Check your connection and try again."

/** Rejects as soon as `signal` aborts, whatever the work is still doing. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('The conversion was cancelled.', 'AbortError'))
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export function pictureRunner(settings: ImageSettings): Runner {
  return async (job, { signal }) => {
    const engine = await abortable(
      loadEngine().catch((error: unknown) => {
        throw new ConversionError(NOT_LOADED, String(error))
      }),
      signal,
    )
    const { blob, note } = await abortable(engine.convert(job.file, settings, signal), signal)
    return { blob, note, ext: settings.format }
  }
}
