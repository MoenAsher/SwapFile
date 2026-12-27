import { useCallback, useEffect, useRef, useState } from 'react'
import { MessageDialog } from '../../components/MessageDialog'
import { checkMemory, expectedOutputBytes, tooLargeMessage } from '../../lib/memory'
import type { Job } from '../../queue/types'
import type { SettingsFor, UseMemoryGuard } from './contracts'
import { isMobile } from './device'
import { mountsInputs } from './engine'

/** Files the user has already chosen to try anyway, so they aren't asked about again. */
const accepted = new WeakSet<File>()

interface Warning {
  files: File[]
  message: string
  /** Set when more than one file is too large: the largest of them. */
  largest?: string
}

/** Null when every job fits. */
function warningFor(jobs: Job[], settingsFor: SettingsFor): Warning | null {
  const mobile = isMobile()
  const { deviceMemory } = navigator as Navigator & { deviceMemory?: number }
  const mounted = mountsInputs()
  const tooLarge = jobs.filter((job) => {
    const { file, probe } = job
    if (accepted.has(file)) return false
    return checkMemory({
      inputBytes: file.size,
      // With nothing known about the file, only its own size counts.
      outputBytes: probe ? expectedOutputBytes(file.size, probe, settingsFor(job)) : 0,
      mounted: probe ? mounted : true,
      mobile,
      deviceMemoryGB: deviceMemory,
    }).tooLarge
  })
  if (!tooLarge.length) return null

  const largest = tooLarge.reduce((a, b) => (b.file.size > a.file.size ? b : a))
  const settings = settingsFor(largest)
  const fast = settings.kind !== 'video' || settings.preset === 'fast'
  return {
    files: tooLarge.map((job) => job.file),
    message: tooLargeMessage(largest.file.size, { mobile, fast, kind: largest.kind }),
    largest: tooLarge.length > 1 ? largest.file.name : undefined,
  }
}

export const useMemoryGuard: UseMemoryGuard = () => {
  const [warning, setWarning] = useState<Warning | null>(null)
  const answer = useRef<(go: boolean) => void>(undefined)

  const close = useCallback((go: boolean) => {
    answer.current?.(go)
    answer.current = undefined
    setWarning(null)
  }, [])

  // Leaving the page is a no.
  useEffect(() => () => answer.current?.(false), [])

  const confirm = useCallback(
    (jobs: Job[], settingsFor: SettingsFor) => {
      const next = warningFor(jobs, settingsFor)
      if (!next) return Promise.resolve(true)
      close(false)
      setWarning(next)
      return new Promise<boolean>((resolve) => (answer.current = resolve))
    },
    [close],
  )

  const dialog = (
    <MessageDialog
      open={warning !== null}
      title="Large file"
      tone="warning"
      confirmLabel="Try anyway"
      onConfirm={() => {
        warning?.files.forEach((file) => accepted.add(file))
        close(true)
      }}
      onCancel={() => close(false)}
    >
      <p>{warning?.message}</p>
      {warning?.largest && <p>The largest is {warning.largest}.</p>}
    </MessageDialog>
  )

  return { dialog, confirm }
}
