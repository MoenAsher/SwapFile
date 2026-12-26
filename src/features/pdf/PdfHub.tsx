import { Link } from 'react-router-dom'
import { usePage } from '../../app/usePage'
import { useQueue } from '../../queue/store'
import { PDF_TOOLS, TOOLS } from '../tools'
import styles from './PdfHub.module.css'

export default function PdfHub() {
  const heading = usePage(TOOLS.pdf.heading)
  const waiting = useQueue((s) => s.jobs.filter((j) => j.tool === 'pdf').length)

  return (
    <div className={styles.page}>
      <h1 ref={heading} tabIndex={-1}>
        {TOOLS.pdf.heading}
      </h1>
      {waiting > 0 && (
        <p role="status">
          {waiting === 1 ? '1 PDF is' : `${waiting} PDFs are`} ready. What do you want to do?
        </p>
      )}
      <ul className={styles.list}>
        {PDF_TOOLS.map((id) => (
          <li key={id}>
            <Link to={TOOLS[id].path}>
              <span className={styles.label}>{TOOLS[id].label}</span>
              <span className={styles.description}>{TOOLS[id].description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
