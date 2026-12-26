import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { SlidersHorizontal } from 'lucide-react'
import { TOOLS } from '../features/tools'
import { rejectedMessage } from '../lib/messages'
import { useMediaQuery } from '../lib/useMediaQuery'
import { useFormat, useSettings } from '../queue/settings'
import { useQueue } from '../queue/store'
import type { ToolId } from '../queue/types'
import { AppWindow } from './AppWindow'
import { DropZone } from './DropZone'
import { FileRow } from './FileRow'
import { FormatPicker } from './FormatPicker'
import { GroupBox } from './GroupBox'
import { Sheet } from './Sheet'
import { Taskbar } from './Taskbar'
import styles from './ToolPage.module.css'

/** The add, choose, convert flow that every converter shares. */
export function ToolPage({ tool }: { tool: ToolId }) {
  const def = TOOLS[tool]
  const navigate = useNavigate()
  const location = useLocation()
  const allJobs = useQueue((s) => s.jobs)
  const { addFiles, removeJob, clearTool } = useQueue.getState()
  const jobs = allJobs.filter((j) => j.tool === tool)
  const format = useFormat(tool)
  const setFormat = useSettings((s) => s.setFormat)
  const wide = useMediaQuery('(min-width: 64rem)')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [minimised, setMinimised] = useState(false)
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
    <GroupBox label="Output">
      <FormatPicker formats={def.outputs} value={format} onChange={(f) => setFormat(tool, f)} />
    </GroupBox>
  )
  const showPanel = Boolean(settings) && wide && !minimised

  return (
    <div className={styles.page}>
      <AppWindow
        title={def.heading}
        onClose={() => void navigate('/')}
        onMinimise={settings && wide ? () => setMinimised(!minimised) : undefined}
        minimised={minimised}
      >
        <div className={styles.content}>
          <p className={styles.intro}>{def.description}.</p>

          <div className={showPanel ? styles.columns : undefined}>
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
            {showPanel && (
              <aside className={styles.panel} aria-label="Output settings">
                {settings}
              </aside>
            )}
          </div>
        </div>
      </AppWindow>

      {jobs.length > 0 && (
        <Taskbar>
          <p className={styles.note}>Converting isn't switched on in this build yet.</p>
          <button type="button" className="start-button" disabled>
            Convert {countFiles(jobs.length)}
          </button>
          {settings && !wide && (
            <button type="button" className="button" onClick={() => setSheetOpen(true)}>
              <SlidersHorizontal size={20} strokeWidth={1.5} aria-hidden />
              Settings
            </button>
          )}
        </Taskbar>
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
