import { useId } from 'react'
import type { NumberPosition } from '../../../engines/pdf/types'
import styles from './forms.module.css'

const POSITIONS: [NumberPosition, string][] = [
  ['top-left', 'Top left'],
  ['top-center', 'Top centre'],
  ['top-right', 'Top right'],
  ['bottom-left', 'Bottom left'],
  ['bottom-center', 'Bottom centre'],
  ['bottom-right', 'Bottom right'],
]

interface Props {
  value: NumberPosition
  onChange: (position: NumberPosition) => void
}

/** Where on the page, chosen on a drawing of one: three places along the top and three below. */
export function PositionPicker({ value, onChange }: Props) {
  const name = useId()
  return (
    <fieldset className={styles.choice}>
      <legend>Position</legend>
      <div className={styles.sheet}>
        {POSITIONS.map(([position, text]) => (
          <label key={position} title={text}>
            <input
              type="radio"
              name={name}
              aria-label={text}
              checked={position === value}
              onChange={() => onChange(position)}
            />
            <span aria-hidden />
          </label>
        ))}
      </div>
      <p className={styles.hint}>{POSITIONS.find(([position]) => position === value)?.[1]}</p>
    </fieldset>
  )
}
