import { useEffect, useId, useRef, type ReactNode } from 'react'
import styles from './PreviewDialog.module.css'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
}

/**
 * Modal window around one finished file. Mounted only while open. It must close before it
 * unmounts, or the browser doesn't return focus to the button that opened it.
 */
export function PreviewDialog({ title, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      className={`window ${styles.dialog}`}
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <div className="title-bar">
        <h2 id={titleId}>{title}</h2>
      </div>
      <div className={styles.body}>
        {children}
        <button type="button" className="button primary" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}
