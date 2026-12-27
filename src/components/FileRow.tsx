import { useState } from 'react'
import { X } from 'lucide-react'
import { formatBytes, middleSplit } from '../lib/filenames'
import type { Job } from '../queue/types'
import { AudioPlayer, isSound } from './AudioPlayer'
import type { FileRowProps } from './contracts'
import { FileThumb } from './FileThumb'
import { Elapsed } from './ElapsedTime'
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

type Props = FileRowProps & {
  /** Short labels about how the file will be converted. */
  tags?: string[]
  /** Leaves out the status, for a file that isn't converted by itself. */
  plain?: boolean
}

export function FileRow({ job, onRemove, note, actions, tags, plain }: Props) {
  const [showLog, setShowLog] = useState(false)
  const { file, format, status, error, output, startedAt } = job
  const [start, end] = middleSplit(file.name)
  const running = status === 'preparing' || status === 'converting'

  return (
    <li className={styles.row} data-job={job.id}>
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
          <span className={styles[status]} hidden={plain}>
            {statusText(job)}
            {/* Some formats report no percentage, so the time shows the file is still going. */}
            {running && startedAt !== undefined && (
              <>
                {' '}
                <Elapsed since={startedAt} />
              </>
            )}
          </span>
        </p>
      </div>
      <button
        type="button"
        className="iconButton"
        data-action="remove"
        aria-label={`${running ? 'Cancel' : 'Remove'} ${file.name}`}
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
      {status === 'done' && output && (
        <p className={styles.output}>
          {output.name} <span>{formatBytes(output.blob.size)}</span>
        </p>
      )}
      {tags && tags.length > 0 && <p className={styles.note}>{tags.join(' · ')}</p>}
      {note && <p className={styles.note}>{note}</p>}
      {status === 'done' && output && isSound(output.blob) && (
        <AudioPlayer key={output.url} blob={output.blob} name={output.name} />
      )}
      {!running && actions && <div className={styles.actions}>{actions}</div>}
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
