import { useEffect, useRef, useState } from 'react'
import { MessageDialog } from '../../components/MessageDialog'
import { showToast } from '../../components/toasts'
import { expectedMode } from '../../engines/ffmpeg/mode'
import { SaferModeCheckbox } from '../../features/media/SaferModeCheckbox'
import { isWebKit, useSaferMode } from '../../features/media/saferMode'
import type { EngineId } from '../../pwa/caches'
import { cachedEngines, clearEngines } from '../../pwa/engines'
import styles from '../About.module.css'

const ENGINES: Record<EngineId, string> = {
  'ffmpeg-mt': 'Video and audio, Fast mode',
  'ffmpeg-st': 'Video and audio, Slow mode',
  heic: 'Opening HEIC photos',
  avif: 'Saving AVIF pictures',
  pdf: 'Showing and converting PDF pages',
}

function mode(safer: boolean): string {
  if (expectedMode() === 'mt')
    return safer
      ? 'Fast mode, but re-encodes run in Slow mode, on one processor core, because safer mode is on.'
      : 'Fast mode: video converts on several processor cores.'
  const why = crossOriginIsolated
    ? "they didn't start on this device before"
    : "this browser hasn't allowed it for this page"
  return `Slow mode: video converts on one processor core, because ${why}. Fast copies are still quick.`
}

/** What is on this device, how video will run, and the way to remove it all. */
export function Engines() {
  const [cached, setCached] = useState<Set<EngineId>>()
  const [asking, setAsking] = useState(false)
  const safer = useSaferMode()
  const button = useRef<HTMLButtonElement>(null)
  const asked = useRef(false)

  useEffect(() => void cachedEngines().then(setCached), [])

  // Safari doesn't focus a button that is tapped, so the dialog has nowhere to go back to.
  useEffect(() => {
    if (asked.current && !asking) button.current?.focus()
    asked.current = asking
  }, [asking])

  async function clear() {
    setAsking(false)
    try {
      await clearEngines()
    } catch {
      showToast({
        tone: 'error',
        title: "Couldn't clear",
        body: "Clear this site's data in your browser's settings instead.",
      })
    }
    setCached(await cachedEngines())
  }

  return (
    <>
      <h2>Engines on this device</h2>
      <ul className={styles.engines}>
        {(Object.keys(ENGINES) as EngineId[]).map((id) => (
          <li key={id}>
            <span>{ENGINES[id]}</span>
            <span className={styles.note}>
              {!cached ? 'Checking…' : cached.has(id) ? 'On this device' : 'Not downloaded yet'}
            </span>
          </li>
        ))}
      </ul>
      <p>{mode(safer)}</p>
      {isWebKit() && (
        <>
          <h3>Video in Safari</h3>
          <p>
            Safari sometimes reloads the page while a video is being re-encoded. Safer mode avoids
            that but takes several times longer. Fast copies stay as quick as before.
          </p>
          <SaferModeCheckbox />
        </>
      )}
      <p>
        <button ref={button} type="button" className="button" onClick={() => setAsking(true)}>
          Clear cached engines
        </button>
      </p>
      <MessageDialog
        open={asking}
        tone="warning"
        title="Clear cached engines?"
        confirmLabel="Clear"
        onConfirm={() => void clear()}
        onCancel={() => setAsking(false)}
      >
        <p>
          This removes the downloaded engines, and any files shared with the app that you haven't
          opened. The engines download again the next time you need them.
        </p>
      </MessageDialog>
    </>
  )
}
