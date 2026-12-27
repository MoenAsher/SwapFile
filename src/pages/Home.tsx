import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { usePage } from '../app/usePage'
import { DropZone } from '../components/DropZone'
import { MAIN_TOOLS, TOOL_FOR_KIND, TOOLS } from '../features/tools'
import { detectFile, type Detected } from '../lib/detect'
import { rejectedMessage } from '../lib/messages'
import { useRuns } from '../queue/scheduler'
import { useQueue } from '../queue/store'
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
    const groups = new Map<MainTool, { file: File; detected: Detected }[]>()
    const rejected: string[] = []
    const items = await Promise.all(
      files.map(async (file) => ({ file, detected: await detectFile(file) })),
    )
    for (const item of items) {
      const { kind } = item.detected
      if (kind === 'unknown') {
        rejected.push(item.file.name)
        continue
      }
      const tool = TOOL_FOR_KIND[kind]
      groups.set(tool, [...(groups.get(tool) ?? []), item])
    }

    const notes = rejected.length ? [rejectedMessage(rejected)] : []
    const [main, ...others] = [...groups].sort((a, b) => b[1].length - a[1].length)
    if (!main) {
      setMessage(notes.join(' '))
      return
    }
    const { addDetected, hold } = useQueue.getState()
    for (const [tool, group] of groups) {
      // A run would start these unasked, so the tool's page checks their size first.
      const midRun =
        (tool === 'video' || tool === 'audio') && useRuns.getState().startedAt[tool] !== undefined
      if (midRun)
        hold(
          tool,
          group.map(({ file }) => file),
        )
      else addDetected(tool, group)
    }
    for (const [tool, group] of others) {
      const count = group.length === 1 ? '1 file is' : `${group.length} files are`
      notes.push(`${count} waiting in ${TOOLS[tool].label}.`)
    }
    navigate(TOOLS[main[0]].path, { state: { notice: notes.join(' ') } })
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
