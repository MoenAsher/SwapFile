import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { SlidersHorizontal, X } from 'lucide-react'
import { isIOS } from '../features/media/device'
import { TOOLS } from '../features/tools'
import { detectFile } from '../lib/detect'
import { countFiles, notAudioMessage, notVideoMessage, rejectedMessage } from '../lib/messages'
import { useFocusHandover } from '../lib/useFocusHandover'
import { useMediaQuery } from '../lib/useMediaQuery'
import type { Runner } from '../queue/contracts'
import { cancelJob, resetJobs, useRuns } from '../queue/scheduler'
import { useFormat, useSettings } from '../queue/settings'
import { useQueue } from '../queue/store'
import type { Job, ToolId } from '../queue/types'
import { AppWindow } from './AppWindow'
import { isSound } from './AudioPlayer'
import { applySettings } from './customise'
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

/** For a tool that works on all its files at once, through `features/pdf/task.ts`. */
export interface Combine {
  /** The main button, such as "Merge 3 PDFs". */
  label: string
  /** False while something is missing, which the page itself explains. */
  ready: boolean
  /** Calls startTask. */
  start: () => void
  running: boolean
  progress: number | null
  startedAt?: number
  /** TaskResults. */
  results: ReactNode
  /** Drops the task: called when files are added or removed, since the result no longer fits. */
  clear: () => void
}

interface Props {
  tool: ToolId
  /** The batch's settings groups. Without them, a tool with outputs offers its formats. */
  settings?: ReactNode
  /**
   * Makes the converter for one run over these files, or nothing when the user backs out. A tool
   * without it can't convert yet.
   */
  createRunner?: (jobs: Job[]) => Runner | Promise<Runner | undefined>
  concurrency?: number
  /** Instead of createRunner. */
  combine?: Combine
  /** Works on one file: picking another takes its place. */
  single?: boolean
  /** Shown in place of the file rows, for a tool that lists its files or pages in its own way. */
  list?: ReactNode
  /**
   * Asked about files picked while a run is on, since that run would start them unasked. False
   * leaves them out.
   */
  admit?: (jobs: Job[]) => Promise<boolean>
  /** The "Customise this file" dialog. Rows get its buttons when this is given. */
  customise?: (job: Job, onClose: () => void) => ReactNode
  /** Lines under a file, such as the way it will be converted. */
  tags?: (job: Job) => string[]
  /** Anything to say above the file list. */
  notices?: ReactNode
  /** A hint for below the file list, where turning up late moves nothing. */
  hint?: string
  /** Tray text in the taskbar. */
  status?: string
  /** Shows a finished file in a dialog. */
  preview?: (output: Output) => ReactNode
}

/** The add, choose, convert flow that every converter shares. */
export function ToolPage({
  tool,
  settings: ownSettings,
  createRunner,
  concurrency,
  combine,
  single,
  list,
  admit,
  customise,
  tags,
  notices,
  hint,
  status,
  preview,
}: Props) {
  const def = TOOLS[tool]
  const navigate = useNavigate()
  const location = useLocation()
  const allJobs = useQueue((s) => s.jobs)
  const { addDetected, removeJob, clearTool } = useQueue.getState()
  const jobs = allJobs.filter((j) => j.tool === tool)
  const runStartedAt = useRuns((s) => s.startedAt[tool])
  const startedAt = combine?.running ? combine.startedAt : runStartedAt
  const running = combine?.running ?? startedAt !== undefined
  const waiting = jobs.filter((j) => j.status === 'waiting').length
  const failed = jobs.filter((j) => j.status === 'failed').length
  const finished = jobs.flatMap((j) =>
    j.status === 'done' && j.output ? [{ name: j.output.name, blob: j.output.blob }] : [],
  )
  const [previewing, setPreviewing] = useState<Output>()
  const [customising, setCustomising] = useState<string>()
  const custom = jobs.find((j) => j.id === customising)
  const format = useFormat(tool)
  const setFormat = useSettings((s) => s.setFormat)
  // An iPhone greys out camera clips whatever the filter names, so there it is left off.
  const accept = def.kinds.includes('video') && isIOS() ? undefined : def.accept
  const wide = useMediaQuery('(min-width: 64rem)')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [minimised, setMinimised] = useState(false)
  const [message, setMessage] = useState(
    () => (location.state as { notice?: string } | null)?.notice ?? '',
  )

  // Removing a file takes its button away. Unless the focus went elsewhere, it goes to the file
  // that took its place, or to the picker when none is left.
  const filesPanel = useRef<HTMLElement>(null)
  const ids = jobs.map((j) => j.id).join()
  const lastIds = useRef(ids)
  useEffect(() => {
    const before = lastIds.current.split(',')
    lastIds.current = ids
    const removed = before.findIndex((id) => id && !ids.includes(id))
    if (removed < 0 || document.activeElement !== document.body) return
    const buttons = filesPanel.current?.querySelectorAll<HTMLElement>('[data-action="remove"]')
    const next = buttons?.[Math.min(removed, buttons.length - 1)]
    ;(next ?? filesPanel.current?.querySelector('button'))?.focus({ preventScroll: true })
  }, [ids])

  /** How often the list was cleared. */
  const clears = useRef(0)

  async function add(files: File[], notice?: string) {
    const before = clears.current
    let items = await Promise.all(
      files.map(async (file) => ({ file, detected: await detectFile(file) })),
    )
    // Cleared while they were being read, so they go too.
    if (clears.current !== before) return
    const usable = items.flatMap(({ file, detected: { kind, format } }): Job[] =>
      kind !== 'unknown' && def.kinds.includes(kind)
        ? [{ id: file.name, tool, file, kind, format, status: 'waiting', progress: 0 }]
        : [],
    )
    let extra = 0
    if (single && usable.length) {
      extra = usable.length - 1
      items = items.filter(({ file }) => !usable.slice(1).some((job) => job.file === file))
      clearTool(tool)
    }
    if (usable.length) combine?.clear()
    let withheld = 0
    const midRun = useRuns.getState().startedAt[tool] !== undefined
    if (admit && midRun && usable.length && !(await admit(usable))) {
      withheld = usable.length
      items = items.filter(({ file }) => !usable.some((job) => job.file === file))
    }
    const { added, rejected } = addDetected(tool, items)
    const parts = notice ? [notice] : []
    if (added) parts.push(`${countFiles(added)} added.`)
    if (extra) parts.push('This tool takes one file at a time, so only the first was added.')
    if (withheld) parts.push(`${countFiles(withheld)} not added.`)
    if (rejected.length) {
      const alone = files.length === 1
      parts.push(
        tool === 'video'
          ? notVideoMessage(rejected, alone)
          : tool === 'audio'
            ? notAudioMessage(rejected, alone)
            : rejectedMessage(rejected, def.heading),
      )
    }
    setMessage(parts.join(' '))
  }

  // Once, on arrival: only Home holds files back, and it isn't open at the same time.
  useEffect(() => {
    const held = useQueue.getState().takeHeld(tool)
    // Nothing is set until the files have been looked at.
    if (held.length) void add(held, message)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function convert() {
    if (!createRunner) return
    const runner = await createRunner(waiting ? jobs.filter((j) => j.status === 'waiting') : jobs)
    if (!runner) return
    if (!waiting) resetJobs(tool)
    void run(tool, runner, concurrency)
  }

  const busy = (job: Job) => job.status === 'preparing' || job.status === 'converting'

  function rowActions(job: Job) {
    if (!job.output && !customise) return undefined
    return (
      <>
        {job.output && (
          <ResultActions
            output={job.output}
            // Sound has its player in the row.
            onPreview={
              preview && !isSound(job.output.blob) ? () => setPreviewing(job.output) : undefined
            }
          />
        )}
        {customise && (
          <button
            type="button"
            className="textButton"
            aria-label={`Customise this file: ${job.file.name}`}
            onClick={() => setCustomising(job.id)}
          >
            Customise this file
          </button>
        )}
        {customise && job.settings && (
          <button
            type="button"
            className="textButton"
            aria-label={`Use batch settings: ${job.file.name}`}
            onClick={(e) => {
              // This button goes away, so focus moves to the one beside it.
              ;(e.currentTarget.previousElementSibling as HTMLElement).focus()
              applySettings(job, undefined)
            }}
          >
            Use batch settings
          </button>
        )}
      </>
    )
  }

  const mainButton = useFocusHandover()

  const settings =
    ownSettings ??
    (def.outputs.length > 0 && (
      <GroupBox label="Output">
        <FormatPicker
          formats={def.outputs}
          slow={def.slow}
          value={format}
          onChange={(f) => setFormat(tool, f)}
        />
      </GroupBox>
    ))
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
            <section ref={filesPanel} className={styles.files} aria-label="Files">
              {!combine?.running && (
                <DropZone
                  accept={accept}
                  showAll={accept !== undefined}
                  onFiles={(files) => void add(files)}
                  compact={jobs.length > 0}
                  buttonLabel={
                    jobs.length === 0
                      ? 'Choose files'
                      : single
                        ? 'Choose another file'
                        : 'Add more files'
                  }
                />
              )}
              {def.help && <p className={styles.help}>{def.help}</p>}
              <p role="status" className={styles.message}>
                {message}
              </p>
              {notices}
              {jobs.length === 0 ? (
                <p className={styles.help}>No files yet.</p>
              ) : (
                <>
                  {list ?? (
                    <ul className={styles.list} aria-label="Files to convert">
                      {jobs.map((job) => (
                        <FileRow
                          key={job.id}
                          job={job}
                          plain={combine !== undefined}
                          onRemove={() => {
                            combine?.clear()
                            if (busy(job)) cancelJob(job.id)
                            else removeJob(job.id)
                          }}
                          note={job.note}
                          tags={[
                            ...(tags?.(job) ?? []),
                            ...(job.settings ? ['Custom settings'] : []),
                          ]}
                          actions={rowActions(job)}
                        />
                      ))}
                    </ul>
                  )}
                  {combine?.results}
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
                      clears.current++
                      silence(tool)
                      combine?.clear()
                      clearTool(tool)
                      setMessage('List cleared.')
                    }}
                  >
                    Clear list
                  </button>
                  {hint && <p className={styles.hint}>{hint}</p>}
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
        <Taskbar runningSince={startedAt} status={status}>
          {running ? (
            <>
              <button
                ref={mainButton}
                type="button"
                className="button"
                onClick={combine?.clear ?? (() => stop(tool))}
              >
                <X size={20} strokeWidth={1.5} aria-hidden />
                Cancel
              </button>
              <div className={styles.overall}>
                <SegmentedProgress
                  value={combine ? combine.progress : overallProgress(jobs, startedAt ?? 0)}
                  label="Overall progress"
                />
              </div>
            </>
          ) : (
            <button
              ref={mainButton}
              type="button"
              className="start-button"
              disabled={combine && !combine.ready}
              onClick={combine?.start ?? (() => void convert())}
            >
              {combine
                ? combine.label
                : waiting
                  ? `Convert ${countFiles(waiting)}`
                  : 'Convert again'}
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

      {custom && customise?.(custom, () => setCustomising(undefined))}

      {preview && previewing && (
        <PreviewDialog
          title={previewing.name}
          blob={previewing.blob}
          onClose={() => setPreviewing(undefined)}
        >
          {(url) => preview({ ...previewing, url })}
        </PreviewDialog>
      )}
    </div>
  )
}
