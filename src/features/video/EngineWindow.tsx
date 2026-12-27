import { useId, useState } from 'react'
import { SegmentedProgress } from '../../components/SegmentedProgress'
import type { EngineStatus } from '../../engines/ffmpeg/types'
import styles from './VideoPage.module.css'

interface Props {
  status: EngineStatus
  /** The page it sits on. */
  kind: 'video' | 'audio'
}

/** What the engine is doing while it loads, or why it couldn't. Nothing otherwise. */
export function EngineWindow({ status, kind }: Props) {
  const [showLog, setShowLog] = useState(false)
  const titleId = useId()
  // A window that goes away moves the buttons below it, and a tap on one of them then misses. So it
  // only comes for a download, and stays until the page is left.
  const [shown, setShown] = useState(false)
  const [ready, setReady] = useState(false)
  if (status.state === 'downloading' && !shown) setShown(true)
  if (status.state === 'ready' && !ready) setReady(true)
  if (status.state !== 'failed' && !shown) return null

  return (
    <section className={`window ${styles.engine}`} aria-labelledby={titleId}>
      <div className="title-bar">
        <h2 id={titleId}>{kind === 'video' ? 'Video' : 'Audio'} engine</h2>
      </div>
      <div className={styles.body}>
        <p aria-live="polite" className={styles.state}>
          {status.state === 'failed'
            ? status.message
            : status.state === 'downloading'
              ? `Loading ${kind} engine (about ${status.downloadMB} MB, first time only)`
              : status.state === 'starting' && !ready
                ? 'Starting'
                : 'Ready'}
        </p>
        {status.state === 'failed' ? (
          <>
            <button
              type="button"
              className="textButton"
              aria-expanded={showLog}
              onClick={() => setShowLog(!showLog)}
            >
              Details
            </button>
            {showLog && (
              <pre className={styles.log} tabIndex={0}>
                {status.log}
              </pre>
            )}
          </>
        ) : (
          <SegmentedProgress
            value={
              status.state === 'downloading'
                ? (status.loaded / status.total) * 100
                : ready
                  ? 100
                  : null
            }
            label={`Loading ${kind} engine`}
          />
        )}
      </div>
    </section>
  )
}
