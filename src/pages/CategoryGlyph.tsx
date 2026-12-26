import type { MAIN_TOOLS } from '../features/tools'
import styles from './Home.module.css'

/** Our own flat line drawings for the four categories. */
export function CategoryGlyph({ tool }: { tool: (typeof MAIN_TOOLS)[number] }) {
  return (
    <svg className={styles.glyph} width="40" height="40" viewBox="0 0 40 40" aria-hidden>
      {tool === 'video' && (
        <>
          <path d="M5 15h30v19H5zM5 15l-1-6 29-5 1 6-29 5M12 8l5 5M22 6l5 5" />
          <path className={styles.accent} d="M17 20l9 5-9 5z" />
        </>
      )}
      {tool === 'pictures' && (
        <>
          <path d="M5 7h30v26H5zM5 29l10-10 8 8 5-5 7 7" />
          <circle className={styles.accent} cx="27" cy="14" r="3" />
        </>
      )}
      {tool === 'pdf' && (
        <>
          <path d="M12 9V4h17l6 6v21h-6M5 9h18l6 6v21H5zM23 9v6h6" />
          <path className={styles.accent} d="M10 20h13v3H10zM10 27h13v3H10z" />
        </>
      )}
      {tool === 'audio' && (
        <>
          <path d="M5 16v8M11 10v20M29 12v16M35 17v6" />
          <path className={styles.accent} d="M16 5h3v30h-3zM22 13h2v14h-2z" />
        </>
      )}
    </svg>
  )
}
