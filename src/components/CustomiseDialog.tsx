import { useEffect, useId, useRef, useState, type ComponentType } from 'react'
import { useQueue } from '../queue/store'
import type { Job } from '../queue/types'
import styles from './CustomiseDialog.module.css'
import { applySettings } from './customise'

interface Props<T> {
  job: Job
  /** The batch's settings, where a file without its own starts from. */
  batch: T
  Controls: ComponentType<{ value: T; onChange: (next: T) => void }>
  onClose: () => void
}

/** "Customise this file": the batch's controls, bound to one file's copy of the settings. */
export function CustomiseDialog<T extends Record<string, unknown>>({
  job,
  batch,
  Controls,
  onClose,
}: Props<T>) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [value, setValue] = useState(() => (job.settings as T | undefined) ?? batch)

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  // Once the file has been taken by a run, these settings can no longer apply to it.
  const [openedAt] = useState(job.startedAt)
  // A run gives a new start time. Saving these settings clears it, which must not count.
  const overtaken =
    job.status === 'preparing' ||
    job.status === 'converting' ||
    (job.startedAt !== undefined && job.startedAt !== openedAt)
  useEffect(() => {
    if (!overtaken) return
    dialog.current?.close()
    // The button that opened the dialog is gone, so focus goes to the file's row.
    document.querySelector<HTMLElement>(`[data-job="${job.id}"] button`)?.focus()
  }, [overtaken, job.id])

  function save() {
    const latest = useQueue.getState().jobs.find((j) => j.id === job.id)
    if (latest) applySettings(latest, value)
    dialog.current?.close()
  }

  return (
    <dialog
      ref={dialog}
      className={`window ${styles.dialog}`}
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <div className="title-bar">
        <h2 id={titleId}>Customise this file</h2>
      </div>
      <div className={styles.body}>
        <p className={styles.name}>{job.file.name}</p>
        <Controls value={value} onChange={setValue} />
      </div>
      <div className={styles.actions}>
        <button type="button" className="button primary" onClick={save}>
          Use these settings
        </button>
        <button type="button" className="button" onClick={() => dialog.current?.close()}>
          Cancel
        </button>
      </div>
    </dialog>
  )
}
