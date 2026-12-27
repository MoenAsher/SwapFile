import styles from './SaferModeCheckbox.module.css'
import { setSaferMode, useSaferMode } from './saferMode'

export function SaferModeCheckbox() {
  return (
    <label className={styles.option}>
      <input
        type="checkbox"
        checked={useSaferMode()}
        onChange={(e) => setSaferMode(e.target.checked)}
      />
      <span>Use safer mode for re-encodes on this device</span>
    </label>
  )
}
