import { Link } from 'react-router-dom'
import { usePage } from '../app/usePage'
import styles from './About.module.css'

export function NotFound() {
  const heading = usePage('Page not found')
  return (
    <div className={styles.page}>
      <h1 ref={heading} tabIndex={-1}>
        Page not found
      </h1>
      <p>
        <Link to="/">Go to the start page</Link>
      </p>
    </div>
  )
}
