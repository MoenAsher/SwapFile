import { X } from 'lucide-react'
import { dismissToast, useToasts } from './toasts'
import styles from './ToastHost.module.css'

/** Balloon tips above the taskbar. The live region stays mounted so new ones are announced. */
export function ToastHost() {
  const toasts = useToasts((s) => s.toasts)
  return (
    <div className={styles.host} aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`${styles.balloon} ${styles[t.tone]}`}>
          <p className={styles.title}>{t.title}</p>
          <p className={styles.text}>{t.body}</p>
          {t.action && (
            <button type="button" className={`button ${styles.action}`} onClick={t.action.onSelect}>
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            className={`iconButton ${styles.dismiss}`}
            aria-label={`Dismiss: ${t.title}`}
            onClick={() => dismissToast(t.id)}
          >
            <X size={20} strokeWidth={1.5} aria-hidden />
          </button>
        </div>
      ))}
    </div>
  )
}
