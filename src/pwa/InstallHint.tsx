import { X } from 'lucide-react'
import { dismissHint, useInstall } from './install'
import styles from './InstallHint.module.css'

/** Tells iPhone users once how to add the app to the Home Screen. */
export function InstallHint() {
  const shown = useInstall((s) => s.hint)
  // The live region stays mounted so that the hint is announced.
  return (
    <div className={styles.host} aria-live="polite">
      {shown && (
        <div className={styles.hint}>
          <p>Tap Share, then Add to Home Screen</p>
          <button
            type="button"
            className="iconButton"
            aria-label="Dismiss: Add to Home Screen"
            onClick={dismissHint}
          >
            <X size={20} strokeWidth={1.5} aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
