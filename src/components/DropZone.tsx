import { useRef, useState, type DragEvent } from 'react'
import { Plus } from 'lucide-react'
import { useMediaQuery } from '../lib/useMediaQuery'
import styles from './DropZone.module.css'

interface Props {
  onFiles: (files: File[]) => void
  accept?: string
  prompt?: string
  buttonLabel?: string
  compact?: boolean
}

export function DropZone({
  onFiles,
  accept,
  prompt,
  buttonLabel = 'Choose files',
  compact = false,
}: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const device = useMediaQuery('(pointer: coarse)') ? 'phone' : 'computer'

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setOver(false)
    const files = [...e.dataTransfer.files]
    if (files.length) onFiles(files)
  }

  return (
    <div
      className={`${styles.zone} ${compact ? styles.compact : ''} ${over ? styles.over : ''}`}
      data-testid="drop-zone"
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={onDrop}
    >
      {!compact && <p>{prompt ?? `Drop files here, or choose them from your ${device}.`}</p>}
      <button
        type="button"
        className={compact ? 'button' : 'button primary'}
        onClick={() => input.current?.click()}
      >
        <Plus size={20} strokeWidth={1.5} aria-hidden />
        {buttonLabel}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={accept}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          // Reset so choosing the same file again still fires a change event.
          e.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
    </div>
  )
}
