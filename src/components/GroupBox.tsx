import type { GroupBoxProps } from './contracts'
import styles from './GroupBox.module.css'

export function GroupBox({ label, children }: GroupBoxProps) {
  return (
    <fieldset className={styles.box}>
      <legend>{label}</legend>
      {children}
    </fieldset>
  )
}
