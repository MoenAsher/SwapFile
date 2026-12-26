import { Minus, Square, X } from 'lucide-react'
import { usePage } from '../app/usePage'
import styles from './AppWindow.module.css'
import type { AppWindowProps } from './contracts'

/** The frame around a tool. Its title is the page's heading and takes focus on navigation. */
export function AppWindow({ title, onClose, onMinimise, minimised, children }: AppWindowProps) {
  const heading = usePage(title)
  const Glyph = minimised ? Square : Minus

  return (
    <div className="window">
      <div className="title-bar">
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {onMinimise && (
          <button
            type="button"
            className={styles.control}
            aria-label={minimised ? 'Restore settings panel' : 'Minimise settings panel'}
            aria-expanded={!minimised}
            onClick={onMinimise}
          >
            <span className={styles.glyph}>
              <Glyph size={14} strokeWidth={3} aria-hidden />
            </span>
          </button>
        )}
        {onClose && (
          <button type="button" className={styles.control} aria-label="Close" onClick={onClose}>
            <span className={`${styles.glyph} ${styles.close}`}>
              <X size={16} strokeWidth={3} aria-hidden />
            </span>
          </button>
        )}
      </div>
      <div className={styles.body}>{children}</div>
    </div>
  )
}
