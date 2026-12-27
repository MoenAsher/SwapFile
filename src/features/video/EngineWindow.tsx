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
  // Starting only shows as the end of a download. Alone it is over in a moment, and a window that
  // comes and goes moves the buttons below it under a finger.
  const [downloading, setDownloading] = useState(false)
  if (status.state === 'downloading' && !downloading) setDownloading(true)
  if (status.state === 'ready' && downloading) setDownloading(false)
  if (status.state === 'idle' || status.state === 'ready') return null
  if (status.state === 'starting' && !downloading) return null

  return (
    <section className={`window ${styles.engine}`} aria-labelledby={titleId}>
      <div className="title-bar">
        <h2 id={titleId}>{kind === 'video' ? 'Video' : 'Audio'} engine</h2>
      </div>
      <div className={styles.body}>
        <p aria-live="polite">
          {status.state === 'downloading'
            ? `Loading ${kind} engine (about ${status.downloadMB} MB, first time only)`
            : status.state === 'starting'
              ? 'Starting'
              : status.message}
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
            value={status.state === 'downloading' ? (status.loaded / status.total) * 100 : null}
            label={`Loading ${kind} engine`}
          />
        )}
      </div>
    </section>
  )
}
