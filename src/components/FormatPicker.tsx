import { useId } from 'react'
import styles from './FormatPicker.module.css'

interface Props {
  formats: string[]
  /** Formats that take much longer than the others. */
  slow?: string[]
  value: string | undefined
  onChange: (format: string) => void
}

export function FormatPicker({ formats, slow, value, onChange }: Props) {
  const name = useId()
  return (
    <fieldset className={styles.picker}>
      <legend>Convert to</legend>
      <div className={styles.segments}>
        {formats.map((f) => (
          <label key={f}>
            <input
              type="radio"
              name={name}
              value={f}
              checked={f === value}
              onChange={() => onChange(f)}
            />
            <span>
              {f}
              {slow?.includes(f) && <small> Slow</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
