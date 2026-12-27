import { usePage } from '../app/usePage'
import { APP_NAME } from '../config'
import { Engines } from './about/Engines'
import { Install } from './about/Install'
import { Licences } from './about/Licences'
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
        processor. The first time you use some tools, the page downloads an engine, the program that
        does that job, keeps it on this device, and then works on the files you pick.
      </p>
      <h2>Privacy</h2>
      <p>
        No server reads or stores your files, and there is no account and no tracking. The video and
        audio engine comes from jsDelivr, a public file host. It sees your IP address, as any site
        you visit does, and never a file.
      </p>
      <p>
        There is one exception, on Android. If you clear this site's data and then share a file to{' '}
        {APP_NAME} before opening it again, the file may briefly reach Cloudflare, which hosts the
        site. It is turned away there, and never read or stored.
      </p>
      <Engines />
      {/* Below the first screen: the browser's offer to install comes late and would push text down. */}
      <Install />
      <Licences />
    </div>
  )
}
