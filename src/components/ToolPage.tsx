import { useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { SlidersHorizontal, X } from 'lucide-react'
import { TOOLS } from '../features/tools'
import { countFiles, rejectedMessage } from '../lib/messages'
import { useFocusHandover } from '../lib/useFocusHandover'
import { useMediaQuery } from '../lib/useMediaQuery'
import type { Runner } from '../queue/contracts'
import { cancelJob, resetJobs, useRuns } from '../queue/scheduler'
import { useFormat, useSettings } from '../queue/settings'
import { useQueue } from '../queue/store'
import type { Job, ToolId } from '../queue/types'
import { AppWindow } from './AppWindow'
import { DropZone } from './DropZone'
import { FileRow } from './FileRow'
import { FormatPicker } from './FormatPicker'
import { GroupBox } from './GroupBox'
import { overallProgress } from './overall'
import { PreviewDialog } from './PreviewDialog'
import { ResultActions } from './ResultActions'
import { run, silence, stop } from './run'
import { SegmentedProgress } from './SegmentedProgress'
import { Sheet } from './Sheet'
import { Taskbar } from './Taskbar'
import styles from './ToolPage.module.css'
import { ZipButton } from './ZipButton'

type Output = NonNullable<Job['output']>

interface Props {
  tool: ToolId
  /** Settings groups shown under "Output". */
  settings?: ReactNode
  /** Makes the converter for one run. A tool without it can't convert yet. */
  createRunner?: () => Runner
  concurrency?: number
  /** Shows a finished file in a dialog. */
  preview?: (output: Output) => ReactNode
}

/** The add, choose, convert flow that every converter shares. */
export function ToolPage({
  tool,
  settings: extraSettings,
  createRunner,
  concurrency,
  preview,
}: Props) {
  const def = TOOLS[tool]
  const navigate = useNavigate()
  const location = useLocation()
  const allJobs = useQueue((s) => s.jobs)
  const { addFiles, removeJob, clearTool } = useQueue.getState()
  const jobs = allJobs.filter((j) => j.tool === tool)
  const startedAt = useRuns((s) => s.startedAt[tool])
  const running = startedAt !== undefined
  const waiting = jobs.filter((j) => j.status === 'waiting').length
  const failed = jobs.filter((j) => j.status === 'failed').length
  const finished = jobs.flatMap((j) =>
    j.status === 'done' && j.output ? [{ name: j.output.name, blob: j.output.blob }] : [],
  )
  const [previewing, setPreviewing] = useState<Output>()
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

  function convert() {
    if (!createRunner) return
    if (!waiting) resetJobs(tool)
    void run(tool, createRunner(), concurrency)
  }

  const mainButton = useFocusHandover()

  const settings = def.outputs.length > 0 && (
    <>
      <GroupBox label="Output">
        <FormatPicker
          formats={def.outputs}
          slow={def.slow}
          value={format}
          onChange={(f) => setFormat(tool, f)}
        />
      </GroupBox>
      {extraSettings}
    </>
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
                showAll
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
                      <FileRow
                        key={job.id}
                        job={job}
                        onRemove={() =>
                          job.status === 'preparing' || job.status === 'converting'
                            ? cancelJob(job.id)
                            : removeJob(job.id)
                        }
                        note={job.note}
                        actions={
                          job.output && (
                            <ResultActions
                              output={job.output}
                              onPreview={preview && (() => setPreviewing(job.output))}
                            />
                          )
                        }
                      />
                    ))}
                  </ul>
                  {finished.length >= 2 && <ZipButton tool={tool} files={finished} />}
                  {/* Counts for screen readers while a run is on; the toast reports the end. */}
                  <p aria-live="polite" className="visuallyHidden">
                    {running && finished.length + failed > 0
                      ? `${finished.length} done, ${failed} failed.`
                      : ''}
                  </p>
                  <button
                    type="button"
                    className={`textButton ${styles.clear}`}
                    onClick={() => {
                      silence(tool)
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
        <Taskbar runningSince={startedAt}>
          {!createRunner ? (
            <>
              <p className={styles.note}>Converting isn't switched on in this build yet.</p>
              <button type="button" className="start-button" disabled>
                Convert {countFiles(jobs.length)}
              </button>
            </>
          ) : running ? (
            <>
              <button ref={mainButton} type="button" className="button" onClick={() => stop(tool)}>
                <X size={20} strokeWidth={1.5} aria-hidden />
                Cancel
              </button>
              <div className={styles.overall}>
                <SegmentedProgress
                  value={overallProgress(jobs, startedAt)}
                  label="Overall progress"
                />
              </div>
            </>
          ) : (
            <button ref={mainButton} type="button" className="start-button" onClick={convert}>
              {waiting ? `Convert ${countFiles(waiting)}` : 'Convert again'}
            </button>
          )}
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

      {preview && previewing && (
        <PreviewDialog title={previewing.name} onClose={() => setPreviewing(undefined)}>
          {preview(previewing)}
        </PreviewDialog>
      )}
    </div>
  )
}
