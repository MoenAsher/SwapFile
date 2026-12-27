import { usePage } from '../app/usePage'
import { APP_NAME } from '../config'
import { SaferModeCheckbox } from '../features/media/SaferModeCheckbox'
import { isWebKit } from '../features/media/saferMode'
import styles from './About.module.css'

export default function About() {
  const heading = usePage('About')
  return (
    <div className={styles.page}>
      <h1 ref={heading} tabIndex={-1}>
        About {APP_NAME}
      </h1>
      <p>Your files stay on this device. Nothing is uploaded.</p>
      <h2>How it works</h2>
      <p>
        {APP_NAME} is a web page that does the converting itself, using your phone or computer's own
        processor. There is no server that receives your files, no account and no tracking. The
        first time you use a tool, the page downloads the program it needs, and then works on the
        files you pick.
      </p>
      {isWebKit() && (
        <>
          <h2>Video in Safari</h2>
          <p>
            Safari sometimes reloads the page while a video is being re-encoded. Safer mode avoids
            that but takes several times longer. Fast copies stay as quick as before.
          </p>
          <SaferModeCheckbox />
        </>
      )}
    </div>
  )
}
