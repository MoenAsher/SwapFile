import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { SlidersHorizontal } from 'lucide-react'
import { usePage } from '../app/usePage'
import { TOOLS } from '../features/tools'
import { rejectedMessage } from '../lib/messages'
import { useMediaQuery } from '../lib/useMediaQuery'
import { useFormat, useSettings } from '../queue/settings'
import { useQueue } from '../queue/store'
import type { ToolId } from '../queue/types'
import { BottomBar } from './BottomBar'
import { DropZone } from './DropZone'
import { FileRow } from './FileRow'
import { FormatPicker } from './FormatPicker'
import { Sheet } from './Sheet'
import styles from './ToolPage.module.css'

/** The add, choose, convert flow that every converter shares. */
export function ToolPage({ tool }: { tool: ToolId }) {
  const def = TOOLS[tool]
  const heading = usePage(def.heading)
  const location = useLocation()
  const allJobs = useQueue((s) => s.jobs)
  const { addFiles, removeJob, clearTool } = useQueue.getState()
  const jobs = allJobs.filter((j) => j.tool === tool)
  const format = useFormat(tool)
  const setFormat = useSettings((s) => s.setFormat)
  const wide = useMediaQuery('(min-width: 64rem)')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [message, setMessage] = useState(
    () => (location.state as { notice?: string } | null)?.notice ?? '',
  )

  async function add(files: File[]) {
    const { added, rejected } = await addFiles(tool, files)
    const parts = []
    if (added) parts.push(`${countFiles(added)} added.`)
    if (rejected.length) parts.push(rejectedMessage(rejected, def.heading))
    setMessage(parts.join(' '))
  }

  const settings = def.outputs.length > 0 && (
    <FormatPicker formats={def.outputs} value={format} onChange={(f) => setFormat(tool, f)} />
  )

  return (
    <div className={styles.page}>
      <div className={styles.intro}>
        <h1 ref={heading} tabIndex={-1}>
          {def.heading}
        </h1>
        <p>{def.description}.</p>
      </div>

      <div className={settings && wide ? styles.columns : undefined}>
        <section className={styles.files} aria-label="Files">
          <DropZone
            accept={def.accept}
            onFiles={(files) => void add(files)}
            compact={jobs.length > 0}
            buttonLabel={jobs.length > 0 ? 'Add more files' : 'Choose files'}
          />
          {def.help && <p className={styles.help}>{def.help}</p>}
          <p role="status" className={styles.message}>
            {message}
          </p>
          {jobs.length === 0 ? (
            <p className={styles.help}>No files yet.</p>
          ) : (
            <>
              <ul className={styles.list} aria-label="Files to convert">
                {jobs.map((job) => (
                  <FileRow key={job.id} job={job} onRemove={() => removeJob(job.id)} />
                ))}
              </ul>
              <button
                type="button"
                className={`textButton ${styles.clear}`}
                onClick={() => {
                  clearTool(tool)
                  setMessage('List cleared.')
                }}
              >
                Clear list
              </button>
            </>
          )}
        </section>
        {settings && wide && (
          <aside className={styles.panel} aria-label="Output settings">
            {settings}
          </aside>
        )}
      </div>

      {jobs.length > 0 && (
        <BottomBar note="Converting isn't switched on in this build yet.">
          {settings && !wide && (
            <button type="button" className="button" onClick={() => setSheetOpen(true)}>
              <SlidersHorizontal size={20} strokeWidth={1.5} aria-hidden />
              Settings
            </button>
          )}
          <button type="button" className="button primary" disabled>
            Convert {countFiles(jobs.length)}
          </button>
        </BottomBar>
      )}

      {settings && !wide && (
        <Sheet open={sheetOpen} title="Output settings" onClose={() => setSheetOpen(false)}>
          {settings}
        </Sheet>
      )}
    </div>
  )
}

function countFiles(n: number): string {
  return `${n} ${n === 1 ? 'file' : 'files'}`
}
