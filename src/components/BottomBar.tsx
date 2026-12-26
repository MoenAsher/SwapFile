import type { ReactNode } from 'react'
import styles from './BottomBar.module.css'

/** Main action, kept within thumb reach while the file list scrolls. */
export function BottomBar({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.bar} data-testid="bottom-bar">
      {note && <p className={styles.note}>{note}</p>}
      <div className={styles.actions}>{children}</div>
    </div>
  )
}
