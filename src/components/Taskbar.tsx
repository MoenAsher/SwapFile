import { useEffect, useState } from 'react'
import type { TaskbarProps } from './contracts'
import { formatElapsed } from './elapsed'
import styles from './Taskbar.module.css'

/** Main action, kept within thumb reach while the file list scrolls. */
export function Taskbar({ children, status, runningSince }: TaskbarProps) {
  return (
    <div className={`taskbar ${styles.bar}`} data-testid="taskbar">
      {children}
      {(status || runningSince !== undefined) && (
        <div className={styles.tray}>
          {status && <span>{status}</span>}
          {runningSince !== undefined && <Elapsed since={runningSince} />}
        </div>
      )}
    </div>
  )
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  return <span className={styles.clock}>{formatElapsed(now - since)}</span>
}
