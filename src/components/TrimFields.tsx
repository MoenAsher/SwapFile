import { useId, type ReactNode } from 'react'
import { parseTime, readTrim } from '../queue/settings'
import styles from './TrimFields.module.css'

interface Props {
  start: string
  end: string
  onChange: (patch: { trimStart?: string; trimEnd?: string }) => void
  /** Said below the fields, after anything wrong with them. */
  hint?: ReactNode
}

/** The two trim times, typed by hand, and what is wrong with them. */
export function TrimFields({ start, end, onChange, hint }: Props) {
  const id = useId()
  const trim = readTrim({ trimStart: start, trimEnd: end })
  const unreadable = parseTime(start) === undefined || parseTime(end) === undefined
  const backwards = !unreadable && trim.start === null && trim.end === null && Boolean(end.trim())

  return (
    <>
      <div className={styles.fields}>
        {(['trimStart', 'trimEnd'] as const).map((key) => {
          const value = key === 'trimStart' ? start : end
          return (
            <label key={key} className={styles.field}>
              <span>{key === 'trimStart' ? 'Trim start' : 'Trim end'}</span>
              <input
                type="text"
                autoComplete="off"
                placeholder="0:00"
                value={value}
                aria-invalid={parseTime(value) === undefined}
                aria-describedby={`${id}-trim`}
                onChange={(e) => onChange({ [key]: e.target.value })}
              />
            </label>
          )
        })}
      </div>
      <div id={`${id}-trim`}>
        {unreadable && (
          <p className={styles.problem}>
            Can't read that time. Use 75, 1:15 or 0:01:15.5. Nothing is trimmed.
          </p>
        )}
        {backwards && (
          <p className={styles.problem}>The end must be after the start. Nothing is trimmed.</p>
        )}
        {hint}
      </div>
    </>
  )
}
