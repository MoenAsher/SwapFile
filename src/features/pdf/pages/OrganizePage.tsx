import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import type { GridPage } from '../../../components/contracts'
import { PageGrid } from '../../../components/PageGrid'
import { ToolPage } from '../../../components/ToolPage'
import type { PdfView } from '../../../engines/pdf/types'
import { ConversionError, UNREADABLE } from '../../../lib/errors'
import { splitName } from '../../../lib/filenames'
import { useQueue } from '../../../queue/store'
import { loadPdfEditor, loadPdfViewer } from '../engine'
import { clearTask, startTask, useTask } from '../task'
import { TaskResults } from '../TaskResults'
import styles from '../TaskResults.module.css'

const TOOL = 'pdf/organize'

/** The latest new order, kept so that leaving the page and coming back doesn't lose it. */
const useArrangement = create<{ file?: File; pages?: GridPage[] }>()(() => ({}))

type Opened = { file: File } & ({ view: PdfView } | { error: string })

/** The PDF, open for as long as the page shows this file. */
function useOpened(file: File | undefined): Opened | undefined {
  const [opened, setOpened] = useState<Opened>()

  useEffect(() => {
    if (!file) return
    const stop = new AbortController()
    let view: PdfView | undefined
    void (async () => {
      try {
        const viewer = await loadPdfViewer()
        view = await viewer.open(file, stop.signal)
        // The user may have left while it was opening.
        if (stop.signal.aborted) view.close()
        else setOpened({ file, view })
      } catch (error) {
        if (stop.signal.aborted) return
        const message = error instanceof ConversionError ? error.message : UNREADABLE
        setOpened({ file, error: message })
      }
    })()
    return () => {
      stop.abort()
      view?.close()
    }
  }, [file])

  return opened && opened.file === file ? opened : undefined
}

export default function OrganizePage() {
  const jobs = useQueue((s) => s.jobs)
  const [job, ...extras] = jobs.filter((j) => j.tool === TOOL)
  const file = job?.file
  const opened = useOpened(file)
  const view = opened && 'view' in opened ? opened.view : undefined
  const task = useTask(TOOL)
  const waiting = jobs.filter((j) => j.tool === 'pdf').length
  const grid = useRef<HTMLDivElement>(null)

  // The hub hands over every PDF it holds. Only the first is opened, and the rest go back.
  useEffect(() => {
    extras.forEach((extra) => useQueue.getState().updateJob(extra.id, { tool: 'pdf' }))
  }, [extras])

  const original = useMemo(
    () =>
      Array.from({ length: view?.pageCount ?? 0 }, (_, i): GridPage => ({
        id: String(i + 1),
        page: i + 1,
        turn: 0,
      })),
    [view],
  )
  const saved = useArrangement()
  const pages = (saved.file === file && saved.pages) || original
  const changed =
    pages.length !== original.length || pages.some((p, i) => p.page !== i + 1 || p.turn !== 0)

  function arrange(next: GridPage[]) {
    clearTask(TOOL)
    useArrangement.setState({ file, pages: next })
  }

  function start() {
    if (!file) return
    const plan = pages.map(({ page, turn }) => ({ page, turn }))
    void startTask(TOOL, async (options) => {
      const editor = await loadPdfEditor()
      const { blob, note } = await editor.organize(file, plan, options)
      return { outputs: [{ name: `${splitName(file.name).base}-organized.pdf`, blob }], note }
    })
  }

  return (
    <ToolPage
      tool={TOOL}
      single
      notices={
        job &&
        waiting > 0 && (
          <p>
            {waiting === 1 ? '1 other PDF is' : `${waiting} other PDFs are`} still waiting in PDF
            tools.
          </p>
        )
      }
      combine={{
        ...task,
        label: 'Organize PDF',
        ready: view !== undefined && changed,
        start,
        results: (
          <>
            {file && !opened && <p role="status">Opening the PDF…</p>}
            {opened && 'error' in opened && (
              <div role="alert" className={styles.failed}>
                <p>{opened.error}</p>
              </div>
            )}
            {view && (
              <>
                <div>
                  <button
                    type="button"
                    className="button"
                    disabled={!changed || task.running}
                    onClick={() => {
                      // This button is about to be disabled, which would drop the focus.
                      grid.current?.querySelector('button')?.focus()
                      arrange(original)
                    }}
                  >
                    Put pages back
                  </button>
                </div>
                <div ref={grid}>
                  <PageGrid
                    key={job!.id}
                    view={view}
                    pages={pages}
                    onChange={arrange}
                    disabled={task.running}
                  />
                </div>
              </>
            )}
            <TaskResults tool={TOOL} />
          </>
        ),
      }}
    />
  )
}
