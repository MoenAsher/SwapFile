import { useId } from 'react'
import styles from './forms.module.css'

interface TextFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  /** What is wrong with the value. */
  problem?: string
  /** Shown while nothing is wrong. */
  hint?: string
  numeric?: boolean
}

export function TextField({ label, value, onChange, problem, hint, numeric }: TextFieldProps) {
  const id = useId()
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode={numeric ? 'numeric' : undefined}
        autoComplete="off"
        value={value}
        aria-invalid={problem !== undefined}
        aria-describedby={`${id}-message`}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={`${id}-message`} className={problem ? styles.problem : styles.hint} aria-live="polite">
        {problem ?? hint}
      </p>
    </div>
  )
}

interface ChoiceProps<T extends string> {
  label: string
  options: readonly (readonly [T, string])[]
  value: T
  onChange: (value: T) => void
}

/** A plain radio list. */
export function Choice<T extends string>({ label, options, value, onChange }: ChoiceProps<T>) {
  const name = useId()
  return (
    <fieldset className={styles.choice}>
      <legend>{label}</legend>
      {options.map(([option, text]) => (
        <label key={option}>
          <input
            type="radio"
            name={name}
            checked={option === value}
            onChange={() => onChange(option)}
          />
          {text}
        </label>
      ))}
    </fieldset>
  )
}

interface SliderProps {
  label: string
  value: number
  min: number
  max: number
  /** The value with its unit. */
  text: string
  onChange: (value: number) => void
}

export function Slider({ label, value, min, max, text, onChange }: SliderProps) {
  const id = useId()
  return (
    <div className={styles.field}>
      <div className={styles.sliderLabel}>
        <label htmlFor={id}>{label}</label>
        <span aria-hidden>{text}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={5}
        value={value}
        aria-valuetext={text}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  )
}
