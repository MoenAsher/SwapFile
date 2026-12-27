import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from 'lucide-react'
import { FileThumb } from '../../components/FileThumb'
import { moveItem, useReorder } from '../../components/useReorder'
import { formatBytes } from '../../lib/filenames'
import { useQueue } from '../../queue/store'
import type { PdfToolId } from '../../queue/types'
import styles from './FileOrderList.module.css'

interface Props {
  tool: PdfToolId
  /** While a result is being made. */
  running: boolean
  /** The files or their order changed, so a result no longer fits. */
  onChange: () => void
}

/** The files of a tool that puts them together, in the order it will take them. */
export function FileOrderList({ tool, running, onChange }: Props) {
  const jobs = useQueue((s) => s.jobs).filter((j) => j.tool === tool)
  const ids = jobs.map((j) => j.id)
  const [message, setMessage] = useState('')
  /** What to focus once the change is on screen. */
  const refocus = useRef<() => HTMLElement | null | undefined>(undefined)

  /** False when the file can't go there. */
  function move(from: number, to: number) {
    if (running || to < 0 || to >= jobs.length) return false
    setMessage(`${jobs[from]!.file.name} moved to position ${to + 1}.`)
    onChange()
    useQueue.getState().reorderJobs(tool, moveItem(ids, from, to))
    return true
  }
  const { listRef, dragging, over, start } = useReorder(ids, move)

  const button = (id: string, action: string) =>
    listRef.current?.querySelector<HTMLElement>(
      `[data-reorder="${CSS.escape(id)}"] [data-action="${action}"]`,
    )

  const order = ids.join()
  useLayoutEffect(() => {
    refocus.current?.()?.focus()
    refocus.current = undefined
  }, [order])

  function step(index: number, by: 1 | -1) {
    const id = ids[index]!
    // Reordering moves the button in the document, which can drop the focus. Ask for it only when
    // something moves, or it would be taken at the next unrelated change.
    if (move(index, index + by)) refocus.current = () => button(id, by < 0 ? 'up' : 'down')
  }

  return (
    <>
      <p className="visuallyHidden" aria-live="polite">
        {message}
      </p>
      <ol ref={listRef} className={styles.list} aria-label="Files to convert">
        {jobs.map((job, index) => (
          <li
            key={job.id}
            data-reorder={job.id}
            className={[
              styles.item,
              dragging === job.id && styles.dragging,
              over === job.id && dragging !== job.id && styles.over,
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <FileThumb job={job} />
            <div className={styles.text}>
              <p className={styles.name}>{job.file.name}</p>
              <p className={styles.size}>{formatBytes(job.file.size)}</p>
            </div>
            <div className={styles.controls}>
              {/* For pointers only: the keyboard has the two Move buttons. */}
              <span
                aria-hidden
                className={styles.handle}
                data-action="drag"
                onPointerDown={(e) => !running && start(job.id, e)}
              >
                <GripVertical size={20} strokeWidth={1.5} />
              </span>
              {/* aria-disabled at the ends, so that the focus stays on the file that got there. */}
              <button
                type="button"
                className="iconButton"
                data-action="up"
                aria-label={`Move ${job.file.name} up`}
                aria-disabled={index === 0}
                disabled={running}
                onClick={() => step(index, -1)}
              >
                <ArrowUp size={20} strokeWidth={1.5} aria-hidden />
              </button>
              <button
                type="button"
                className="iconButton"
                data-action="down"
                aria-label={`Move ${job.file.name} down`}
                aria-disabled={index === jobs.length - 1}
                disabled={running}
                onClick={() => step(index, 1)}
              >
                <ArrowDown size={20} strokeWidth={1.5} aria-hidden />
              </button>
              <button
                type="button"
                className="iconButton"
                data-action="remove"
                aria-label={`Remove ${job.file.name}`}
                onClick={() => {
                  const near = ids[index + 1] ?? ids[index - 1]
                  refocus.current = () => (near ? button(near, 'remove') : undefined)
                  onChange()
                  useQueue.getState().removeJob(job.id)
                }}
              >
                <Trash2 size={20} strokeWidth={1.5} aria-hidden />
              </button>
            </div>
          </li>
        ))}
      </ol>
    </>
  )
}
