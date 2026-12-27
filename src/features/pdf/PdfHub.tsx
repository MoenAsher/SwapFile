import { useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AppWindow } from '../../components/AppWindow'
import { formatBytes } from '../../lib/filenames'
import { useQueue } from '../../queue/store'
import type { PdfToolId } from '../../queue/types'
import { TOOLS } from '../tools'
import styles from './PdfHub.module.css'
import { makeRoom } from './waiting'

const GROUPS: [heading: string, tools: PdfToolId[]][] = [
  ['Pages', ['pdf/merge', 'pdf/split', 'pdf/organize']],
  ['Pictures', ['pdf/from-images', 'pdf/to-images']],
  ['Size and marks', ['pdf/compress', 'pdf/number', 'pdf/watermark']],
]

export default function PdfHub() {
  const navigate = useNavigate()
  const jobs = useQueue((s) => s.jobs)
  const waiting = jobs.filter((j) => j.tool === 'pdf')
  const status = useRef<HTMLParagraphElement>(null)
  const location = useLocation()
  // What Home couldn't use, or put elsewhere.
  const [notice] = useState(() => (location.state as { notice?: string } | null)?.notice ?? '')

  return (
    <AppWindow title={TOOLS.pdf.heading} onClose={() => void navigate('/')}>
      <div className={styles.page}>
        <p ref={status} role="status" tabIndex={-1} className={styles.status}>
          {waiting.length > 0 &&
            `${waiting.length === 1 ? '1 PDF is' : `${waiting.length} PDFs are`} ready. What do you want to do? `}
          {notice}
        </p>
        {waiting.length > 0 && (
          <div className={styles.waiting}>
            <ul aria-label="Waiting PDFs">
              {waiting.map((job) => (
                <li key={job.id}>
                  {job.file.name} <span>{formatBytes(job.file.size)}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="button"
              onClick={() => {
                // This button goes away with the list.
                status.current?.focus()
                useQueue.getState().clearTool('pdf')
              }}
            >
              Clear waiting PDFs
            </button>
          </div>
        )}
        {GROUPS.map(([heading, tools]) => (
          <section key={heading} className={styles.group}>
            <h2>{heading}</h2>
            <ul className={styles.list}>
              {tools.map((id) => (
                <li key={id}>
                  <Link
                    to={TOOLS[id].path}
                    onClick={(e) => {
                      // Not when it opens in another tab.
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) makeRoom(id)
                    }}
                  >
                    <span className={styles.label}>{TOOLS[id].label}</span>
                    <span className={styles.description}>{TOOLS[id].description}</span>
                    {waiting.length > 0 && !TOOLS[id].kinds.includes('pdf') && (
                      <span className={styles.refuses}>Takes pictures only, not PDFs.</span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </AppWindow>
  )
}
