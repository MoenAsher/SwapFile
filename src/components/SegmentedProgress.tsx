import { useId } from 'react'
import type { SegmentedProgressProps } from './contracts'
import styles from './SegmentedProgress.module.css'

/** Green blocks in a sunken track. With no value, three blocks slide across it. */
export function SegmentedProgress({ value, label }: SegmentedProgressProps) {
  const blocks = useId()
  const percent = value === null ? null : Math.min(100, Math.max(0, value))

  return (
    <div
      className={styles.track}
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent === null ? undefined : Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={styles.inner}>
        {percent === null ? (
          <div className={styles.slider}>
            <span />
            <span />
            <span />
          </div>
        ) : (
          <svg width="100%" height="100%" aria-hidden>
            <pattern id={blocks} width="10" height="100%" patternUnits="userSpaceOnUse">
              <rect className={styles.block} width="8" height="100%" />
            </pattern>
            <rect width={`${percent}%`} height="100%" fill={`url(#${blocks})`} />
          </svg>
        )}
      </div>
    </div>
  )
}
