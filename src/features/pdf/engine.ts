import { useEffect } from 'react'
import type { PdfEditor, PdfViewer } from '../../engines/pdf/types'
import { ConversionError } from '../../lib/errors'
import { useRuns } from '../../queue/scheduler'

const NOT_LOADED = "The PDF tools couldn't be downloaded. Check your connection and try again."

/** One engine for the whole app, downloaded the first time it is asked for. */
function shared<T extends { dispose(): void }>(download: () => Promise<T>) {
  let engine: Promise<T> | undefined
  return {
    load(): Promise<T> {
      if (engine) return engine
      const loading = download().catch((error: unknown) => {
        // So that the next try downloads it again.
        if (engine === loading) engine = undefined
        throw new ConversionError(NOT_LOADED, String(error))
      })
      return (engine = loading)
    },
    release() {
      engine?.then(
        (e) => e.dispose(),
        () => {},
      )
      engine = undefined
    },
  }
}

const editor = shared<PdfEditor>(() =>
  import('../../engines/pdf/editor').then((m) => m.createPdfEditor()),
)
const viewer = shared<PdfViewer>(() =>
  import('../../engines/pdf/viewer').then((m) => m.createPdfViewer()),
)
export const loadPdfEditor = editor.load
export const loadPdfViewer = viewer.load

/** Pages open and runs under way that still need the engines. */
let users = 0

function releaseIfUnused() {
  const running = Object.keys(useRuns.getState().startedAt).some((tool) => tool.startsWith('pdf'))
  if (users > 0 || running) return
  editor.release()
  viewer.release()
}

// For a run that ends while the user is elsewhere.
useRuns.subscribe(releaseIfUnused)

/** Keeps the engines until the returned function is called. */
export function holdPdfEngines(): () => void {
  let held = true
  users++
  return () => {
    if (!held) return
    held = false
    users--
    releaseIfUnused()
  }
}

/** For a page: the engines stay while it is open. */
export function usePdfEngines() {
  useEffect(holdPdfEngines, [])
}
