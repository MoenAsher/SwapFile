import { useEffect, useId, useRef, type ReactNode } from 'react'
import styles from './Sheet.module.css'

interface Props {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}

/** Bottom sheet. A native modal dialog supplies the focus trap, Escape and focus return. */
export function Sheet({ open, title, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const el = dialog.current
    if (!el || el.open === open) return
    if (open) el.showModal()
    else el.close()
  }, [open])

  return (
    <dialog
      ref={dialog}
      className={styles.sheet}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // The body fills the dialog, so a click on the dialog itself is the backdrop.
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className={styles.body}>
        <div className={styles.handle} aria-hidden />
        <h2 id={titleId}>{title}</h2>
        {children}
        <button type="button" className="button primary" onClick={onClose}>
          Done
        </button>
      </div>
    </dialog>
  )
}
