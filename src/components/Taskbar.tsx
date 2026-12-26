import { useEffect, useRef } from 'react'
import type { TaskbarProps } from './contracts'
import { Elapsed } from './ElapsedTime'
import styles from './Taskbar.module.css'

/** Main action, kept within thumb reach while the file list scrolls. */
export function Taskbar({ children, status, runningSince }: TaskbarProps) {
  const bar = useRef<HTMLDivElement>(null)

  // Toasts sit above the bar, whose height varies and which rests above the footer at the
  // end of the page. So they are told how far its top is from the bottom of the screen.
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const root = document.documentElement
    const measure = () => {
      const clear = Math.max(0, innerHeight - el.getBoundingClientRect().top)
      root.style.setProperty('--taskbar-clear', `${clear}px`)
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
    }
  }, [])

  return (
    <div ref={bar} className={`taskbar ${styles.bar}`} data-testid="taskbar">
      {children}
      {(status || runningSince !== undefined) && (
        <div className={styles.tray}>
          {status && <span>{status}</span>}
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
