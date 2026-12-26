import { useId, useState } from 'react'
import { SegmentedProgress } from '../../components/SegmentedProgress'
import type { EngineStatus } from '../../engines/ffmpeg/types'
import styles from './VideoPage.module.css'

/** What the engine is doing while it loads, or why it couldn't. Nothing otherwise. */
export function EngineWindow({ status }: { status: EngineStatus }) {
  const [showLog, setShowLog] = useState(false)
  const titleId = useId()
  if (status.state === 'idle' || status.state === 'ready') return null

  return (
    <section className={`window ${styles.engine}`} aria-labelledby={titleId}>
      <div className="title-bar">
        <h2 id={titleId}>Video engine</h2>
      </div>
      <div className={styles.body}>
        <p aria-live="polite">
          {status.state === 'downloading'
            ? `Loading video engine (about ${status.downloadMB} MB, first time only)`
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
            label="Loading video engine"
          />
        )}
      </div>
    </section>
  )
}
