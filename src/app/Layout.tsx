import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { ToastHost } from '../components/ToastHost'
import { APP_NAME } from '../config'
import { readUnfinished } from '../features/media/recovery'
import { InstallHint } from '../pwa/InstallHint'
import { MAIN_TOOLS, TOOLS } from '../features/tools'
import styles from './Layout.module.css'

const RecoveryDialog = lazy(() => import('../features/media/RecoveryDialog'))

export function Layout() {
  const [unfinished] = useState(readUnfinished)
  // A file dropped outside a drop zone would otherwise replace the app with that file.
  useEffect(() => {
    const block = (e: DragEvent) => e.preventDefault()
    window.addEventListener('dragover', block)
    window.addEventListener('drop', block)
    return () => {
      window.removeEventListener('dragover', block)
      window.removeEventListener('drop', block)
    }
  }, [])

  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#main">
        Skip to content
      </a>
      <header className={styles.header}>
        <Link to="/" className={styles.name}>
          {APP_NAME}
        </Link>
        <nav aria-label="Main" className={styles.nav}>
          {MAIN_TOOLS.map((id) => (
            <NavLink key={id} to={TOOLS[id].path} className={styles.toolLink}>
              {TOOLS[id].label}
            </NavLink>
          ))}
          <NavLink to="/about">About</NavLink>
        </nav>
      </header>
      <main id="main" className={styles.main} tabIndex={-1}>
        <Suspense fallback={<p className={styles.loading}>Loading…</p>}>
          <Outlet />
        </Suspense>
      </main>
      <footer className={styles.footer}>
        <p>Your files stay on this device. Nothing is uploaded.</p>
        <Link to="/about">How it works</Link>
      </footer>
      <InstallHint />
      <ToastHost />
      {unfinished && (
        <Suspense>
          <RecoveryDialog unfinished={unfinished} />
        </Suspense>
      )}
    </div>
  )
}
