import { useEffect, useRef, useState } from 'react'
import type { Job } from '../queue/types'
import styles from './FileRow.module.css'

/** Picture or first video frame. Shows the format name when the browser can't decode the file. */
export function FileThumb({ job }: { job: Job }) {
  const { file, kind, format } = job
  const media = useRef<HTMLImageElement & HTMLVideoElement>(null)
  const [failed, setFailed] = useState(false)
  const Tag = kind === 'image' ? 'img' : kind === 'video' ? 'video' : null
  const showMedia = Tag !== null && !failed

  useEffect(() => {
    const el = media.current
    if (!el || !showMedia) return
    const url = URL.createObjectURL(file)
    // iOS paints a poster frame only when asked for a time past zero.
    el.src = kind === 'video' ? `${url}#t=0.1` : url
    return () => {
      el.removeAttribute('src')
      // Stops a video's pending reads, which would fail once the URL is gone.
      if (kind === 'video') el.load()
      URL.revokeObjectURL(url)
    }
  }, [file, kind, showMedia])

  return (
    <span className={styles.thumb} aria-hidden>
      {showMedia ? (
        <Tag
          ref={media}
          onError={() => setFailed(true)}
          {...(Tag === 'video' ? { muted: true, playsInline: true, preload: 'metadata' } : {})}
        />
      ) : (
        format.toUpperCase()
      )}
    </span>
  )
}
