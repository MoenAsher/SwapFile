import { useEffect, useState } from 'react'
import type { ImageEngine } from '../../engines/image/types'
import { useRuns } from '../../queue/scheduler'

let engine: Promise<ImageEngine> | undefined

/** One engine for the whole app, downloaded the first time it is asked for. */
export function loadEngine(): Promise<ImageEngine> {
  engine ??= import('../../engines/image/client').then(
    (m) => m.createImageEngine(),
    (error: unknown) => {
      // So that the next try downloads it again.
      engine = undefined
      throw error
    },
  )
  return engine
}

let pageOpen = false

/** Stops the workers once the page is closed and no batch is still using them. */
function releaseIfUnused() {
  if (!engine || pageOpen || useRuns.getState().startedAt.pictures !== undefined) return
  engine.then(
    (e) => e.dispose(),
    () => {},
  )
  engine = undefined
}

// For a batch that ends while the user is elsewhere.
useRuns.subscribe(releaseIfUnused)

/** Loads the engine with the page, and says how many files it takes at once. */
export function useImageEngine(): number | undefined {
  const [concurrency, setConcurrency] = useState<number>()

  useEffect(() => {
    pageOpen = true
    // A failed download is reported by the files that need it.
    loadEngine().then(
      (e) => setConcurrency(e.concurrency),
      () => {},
    )
    return () => {
      pageOpen = false
      releaseIfUnused()
    }
  }, [])

  return concurrency
}
