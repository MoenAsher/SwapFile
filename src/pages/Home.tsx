import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { usePage } from '../app/usePage'
import { DropZone } from '../components/DropZone'
import { takeIn } from '../features/intake'
import { MAIN_TOOLS, TOOLS } from '../features/tools'
import { CategoryGlyph } from './CategoryGlyph'
import styles from './Home.module.css'

type MainTool = (typeof MAIN_TOOLS)[number]

const TILE_FORMATS: Record<MainTool, string> = {
  video: 'MTS MOV MP4 MKV',
  pictures: 'HEIC JPG PNG WebP',
  pdf: 'PDF JPG PNG',
  audio: 'MP3 M4A WAV FLAC',
}

export function Home() {
  const heading = usePage()
  const navigate = useNavigate()
  const [message, setMessage] = useState('')

  async function route(files: File[]) {
    const { path, notice } = await takeIn(files)
    if (path) navigate(path, { state: { notice } })
    else setMessage(notice)
  }

  return (
    <div className={styles.page}>
      <h1 ref={heading} tabIndex={-1} className={styles.heading}>
        Pick a category
      </h1>
      <ul className={styles.tiles}>
        {MAIN_TOOLS.map((id) => (
          <li key={id}>
            <Link to={TOOLS[id].path} className={styles.tile}>
              <CategoryGlyph tool={id} />
              <span className={styles.label}>{TOOLS[id].label}</span>
              <span className={styles.formats}>{TILE_FORMATS[id]}</span>
            </Link>
          </li>
        ))}
      </ul>
      <DropZone onFiles={(files) => void route(files)} prompt="Or drop any file here." />
      <p role="status" className={styles.message}>
        {message}
      </p>
    </div>
  )
}
