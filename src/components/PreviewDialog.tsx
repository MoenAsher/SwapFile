import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { revokeLater } from './lateRevoke'
import styles from './PreviewDialog.module.css'

interface Props {
  title: string
  blob: Blob
  onClose: () => void
  children: (url: string) => ReactNode
}

/**
 * Modal window around one finished file. Mounted only while open. It must close before it
 * unmounts, or the browser doesn't return focus to the button that opened it.
 */
export function PreviewDialog({ title, blob, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  // A URL of its own: the queue revokes the output's the moment the file is cleared.
  const [url] = useState(() => URL.createObjectURL(blob))
  const release = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    clearTimeout(release.current)
    return () => {
      release.current = revokeLater(url)
    }
  }, [url])

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      className={`window ${styles.dialog}`}
      aria-labelledby={titleId}
      onClose={(e) => {
        // A video left loading would go on reading its file after it is released.
        e.currentTarget.querySelectorAll('video').forEach((video) => {
          video.removeAttribute('src')
          video.load()
        })
        onClose()
      }}
    >
      <div className="title-bar">
        <h2 id={titleId}>{title}</h2>
      </div>
      <div className={styles.body}>
        {children(url)}
        <button type="button" className="button primary" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}
