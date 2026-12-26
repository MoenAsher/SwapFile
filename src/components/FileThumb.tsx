import { useEffect, useRef, useState } from 'react'
import type { Job } from '../queue/types'
import styles from './FileRow.module.css'

/** Picture or first video frame. Shows the format name when the browser can't decode the file. */
export function FileThumb({ job }: { job: Job }) {
  const { kind, format } = job
  // Most browsers can't show HEIC, but they can show what it was converted to.
  const source = (format === 'heic' || format === 'heif') && job.output ? job.output.blob : job.file
  const media = useRef<HTMLImageElement & HTMLVideoElement>(null)
  const [failed, setFailed] = useState<Blob>()
  const Tag = kind === 'image' ? 'img' : kind === 'video' ? 'video' : null
  const showMedia = Tag !== null && failed !== source

  useEffect(() => {
    const el = media.current
    if (!el || !showMedia) return
    const url = URL.createObjectURL(source)
    // iOS paints a poster frame only when asked for a time past zero.
    el.src = kind === 'video' ? `${url}#t=0.1` : url
    return () => {
      el.removeAttribute('src')
      // Stops a video's pending reads, which would fail once the URL is gone.
      if (kind === 'video') el.load()
      URL.revokeObjectURL(url)
    }
  }, [source, kind, showMedia])

  return (
    <span className={styles.thumb} aria-hidden>
      {showMedia ? (
        <Tag
          ref={media}
          onError={() => setFailed(source)}
          {...(Tag === 'video' ? { muted: true, playsInline: true, preload: 'metadata' } : {})}
        />
      ) : (
        format.toUpperCase()
      )}
    </span>
  )
}
