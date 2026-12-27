import { useState } from 'react'
import { ResultActions } from '../../components/ResultActions'
import { ZipButton } from '../../components/ZipButton'
import { formatBytes } from '../../lib/filenames'
import type { PdfToolId } from '../../queue/types'
import { useTasks } from './task'
import styles from './TaskResults.module.css'

/** What a task made, or why it failed. */
export function TaskResults({ tool }: { tool: PdfToolId }) {
  const task = useTasks((s) => s[tool])
  const [showLog, setShowLog] = useState(false)

  if (task?.status === 'failed') {
    return (
      <div role="alert" className={styles.failed}>
        <p>{task.error?.message}</p>
        {task.error?.log && (
          <button
            type="button"
            className="textButton"
            aria-expanded={showLog}
            onClick={() => setShowLog(!showLog)}
          >
            Details
          </button>
        )}
        {showLog && (
          <pre className={styles.log} tabIndex={0}>
            {task.error?.log}
          </pre>
        )}
      </div>
    )
  }
  if (task?.status !== 'done') return null
  return (
    <section className={styles.results} aria-label="Finished files">
      {task.note && <p className={styles.note}>{task.note}</p>}
      <ul className={styles.list}>
        {task.outputs.map((output) => (
          <li key={output.name}>
            <p className={styles.name}>
              {output.name} <span>{formatBytes(output.blob.size)}</span>
            </p>
            <div className={styles.actions}>
              <ResultActions output={output} />
            </div>
          </li>
        ))}
      </ul>
      {task.outputs.length >= 2 && <ZipButton tool={tool} files={task.outputs} />}
    </section>
  )
}
