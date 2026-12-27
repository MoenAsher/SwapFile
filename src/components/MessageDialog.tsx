import { useEffect, useId, useRef } from 'react'
import { Info, TriangleAlert } from 'lucide-react'
import type { MessageDialogProps } from './contracts'
import styles from './MessageDialog.module.css'

/** Small modal window for warnings and confirmations. Escape means cancel. */
export function MessageDialog({
  open,
  title,
  tone,
  children,
  confirmLabel = 'OK',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}: MessageDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const bodyId = useId()
  const Glyph = tone === 'warning' ? TriangleAlert : Info
  const dismiss = onCancel ?? onConfirm

  useEffect(() => {
    const el = dialog.current
    if (!el || el.open === open) return
    if (open) el.showModal()
    else el.close()
  }, [open])

  return (
    <dialog
      ref={dialog}
      className={`window ${styles.dialog}`}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClose={() => {
        // Some browsers close on a repeated Escape without asking first.
        if (open) dismiss()
      }}
    >
      <div className="title-bar">
        <h2 id={titleId}>{title}</h2>
      </div>
      <div className={styles.body}>
        <Glyph className={styles[tone]} size={32} strokeWidth={1.5} aria-hidden />
        <div id={bodyId}>{children}</div>
      </div>
      <div className={styles.actions}>
        <button type="button" className="button primary" onClick={onConfirm}>
          {confirmLabel}
        </button>
        {onCancel && (
          <button type="button" className="button" onClick={onCancel}>
            {cancelLabel}
          </button>
        )}
      </div>
    </dialog>
  )
}
