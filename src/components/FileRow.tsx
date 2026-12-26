import { useState } from 'react'
import { X } from 'lucide-react'
import { formatBytes, middleSplit } from '../lib/filenames'
import type { Job } from '../queue/types'
import type { FileRowProps } from './contracts'
import { FileThumb } from './FileThumb'
import styles from './FileRow.module.css'
import { SegmentedProgress } from './SegmentedProgress'

function statusText(job: Job): string {
  switch (job.status) {
    case 'waiting':
      return 'Waiting'
    case 'preparing':
      return 'Preparing'
    case 'converting':
      return job.progress === null ? 'Converting' : `Converting ${Math.round(job.progress)}%`
    case 'done':
      return 'Done'
    case 'failed':
      return 'Failed'
  }
}

export function FileRow({ job, onRemove, note, actions }: FileRowProps) {
  const [showLog, setShowLog] = useState(false)
  const { file, format, status, error } = job
  const [start, end] = middleSplit(file.name)
  const running = status === 'preparing' || status === 'converting'

  return (
    <li className={styles.row}>
      <FileThumb job={job} />
      <div className={styles.text}>
        <p className={styles.name} title={file.name}>
          <span className={styles.nameStart}>{start}</span>
          <span className={styles.nameEnd}>{end}</span>
        </p>
        <p className={styles.meta}>
          <span>
            {formatBytes(file.size)} {format.toUpperCase()}
          </span>
          <span className={styles[status]}>{statusText(job)}</span>
        </p>
      </div>
      <button
        type="button"
        className="iconButton"
        aria-label={`Remove ${file.name}`}
        onClick={onRemove}
      >
        <X size={20} strokeWidth={1.5} aria-hidden />
      </button>
      {error && (
        <div className={styles.error}>
          <p>{error.message}</p>
          {error.log && (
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
              {error.log}
            </pre>
          )}
        </div>
      )}
      {note && <p className={styles.note}>{note}</p>}
      {status === 'done' && actions && <div className={styles.actions}>{actions}</div>}
      {running && (
        <div className={styles.progress}>
          <SegmentedProgress
            value={status === 'preparing' ? null : job.progress}
            label={`Converting ${file.name}`}
          />
        </div>
      )}
    </li>
  )
}
