import { Link, useNavigate } from 'react-router-dom'
import { AppWindow } from '../../components/AppWindow'
import { useQueue } from '../../queue/store'
import { PDF_TOOLS, TOOLS } from '../tools'
import styles from './PdfHub.module.css'

export default function PdfHub() {
  const navigate = useNavigate()
  const waiting = useQueue((s) => s.jobs.filter((j) => j.tool === 'pdf').length)

  return (
    <AppWindow title={TOOLS.pdf.heading} onClose={() => void navigate('/')}>
      <div className={styles.page}>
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
    </AppWindow>
  )
}
