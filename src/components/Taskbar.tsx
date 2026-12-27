import { useEffect, useId, useRef, useState } from 'react'
import type { TaskbarProps } from './contracts'
import { Elapsed } from './ElapsedTime'
import styles from './Taskbar.module.css'

/** Main action, kept within thumb reach while the file list scrolls. */
export function Taskbar({ children, status, runningSince }: TaskbarProps) {
  const bar = useRef<HTMLDivElement>(null)
  const [explaining, setExplaining] = useState(false)
  const explanationId = useId()
  // The one status that needs explaining. A button, so touch and keyboard reach it.
  const slow = status === 'Slow mode'

  // Toasts sit above the bar, whose height varies and which rests above the footer at the
  // end of the page. So they are told how far its top is from the bottom of the screen.
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const root = document.documentElement
    const measure = () => {
      const clear = Math.max(0, innerHeight - el.getBoundingClientRect().top)
      root.style.setProperty('--taskbar-clear', `${clear}px`)
      root.style.setProperty('--taskbar-height', `${el.offsetHeight}px`)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    observer.observe(document.body)
    addEventListener('scroll', measure, { passive: true })
    addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      removeEventListener('scroll', measure)
      removeEventListener('resize', measure)
      root.style.removeProperty('--taskbar-clear')
      root.style.removeProperty('--taskbar-height')
    }
  }, [])

  return (
    <div ref={bar} className={`taskbar ${styles.bar}`} data-testid="taskbar">
      {children}
      {slow && (
        <p id={explanationId} className={styles.explanation} hidden={!explaining}>
          Only one processor core is in use, so converting takes longer. Fast copies are still
          quick.
        </p>
      )}
      {(status || runningSince !== undefined) && (
        <div className={styles.tray}>
          {slow ? (
            <button
              type="button"
              className={styles.why}
              aria-expanded={explaining}
              aria-controls={explanationId}
              onClick={() => setExplaining(!explaining)}
              onKeyDown={(e) => e.key === 'Escape' && setExplaining(false)}
            >
              {status}
            </button>
          ) : (
            status && <span>{status}</span>
          )}
          {runningSince !== undefined && (
            <span className={styles.clock}>
              <Elapsed since={runningSince} />
            </span>
          )}
        </div>
      )}
    </div>
  )
}
