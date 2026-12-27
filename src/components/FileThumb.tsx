import { useEffect, useRef, useState } from 'react'
import { Film } from 'lucide-react'
import { holdPdfEngines, loadPdfViewer } from '../features/pdf/engine'
import type { Job } from '../queue/types'
import { isSound } from './AudioPlayer'
import styles from './FileRow.module.css'
import pdfStyles from './FileThumb.module.css'
import { revokeLater } from './lateRevoke'

/** Long enough for the 48px box on a sharp screen. */
const PDF_EDGE = 96
/** First pages are drawn one after another, so a long list doesn't open every PDF at once. */
let drawing: Promise<unknown> = Promise.resolve()

async function drawFirstPage(file: File, canvas: HTMLCanvasElement, signal: AbortSignal) {
  if (signal.aborted) return
  const release = holdPdfEngines()
  try {
    const viewer = await loadPdfViewer()
    const view = await viewer.open(file, signal)
    try {
      await view.renderThumb(1, canvas, PDF_EDGE, signal)
    } finally {
      view.close()
    }
  } finally {
    release()
  }
}

/** A PDF's first page, drawn when the row is near the screen. `name` until then, or if it can't be. */
function PdfPage({ file, name }: { file: File; name: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [drawn, setDrawn] = useState<File>()

  useEffect(() => {
    if (drawn === file) return
    let stop: AbortController | undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.at(-1)!.isIntersecting) {
          stop?.abort()
          stop = undefined
          return
        }
        if (stop) return
        const { signal } = (stop = new AbortController())
        drawing = drawing
          .then(() => drawFirstPage(file, canvas.current!, signal))
          .then(
            () => !signal.aborted && setDrawn(file),
            () => {},
          )
      },
      { rootMargin: '100% 0px' },
    )
    observer.observe(box.current!)
    return () => {
      observer.disconnect()
      stop?.abort()
    }
  }, [file, drawn])

  return (
    <span ref={box} className={pdfStyles.pdf}>
      {drawn !== file && name}
      <canvas ref={canvas} hidden={drawn !== file} />
    </span>
  )
}

/**
 * Picture or first video frame. A file the browser can't show takes its converted result instead,
 * and until then a film glyph for video or the format name for anything else. A PDF shows its first
 * page.
 */
export function FileThumb({ job }: { job: Job }) {
  const { kind, format, file, output } = job
  const media = useRef<HTMLImageElement & HTMLVideoElement>(null)
  // Not the Blobs themselves: that would keep an output alive after the queue has released it.
  const [failed, setFailed] = useState<{ file?: boolean; output?: string }>({})
  const heic = format === 'heic' || format === 'heif'
  // HEIC is swapped at once: few browsers show it, and the JPG is cheaper to draw.
  // A result that is only sound has nothing to draw.
  const source = output && !isSound(output.blob) && (heic || failed.file) ? output.blob : file
  const shown = source === file ? kind : source.type.startsWith('video/') ? 'video' : 'image'
  const Tag = shown === 'image' ? 'img' : shown === 'video' ? 'video' : null
  const broken = source === file ? failed.file : failed.output === output?.url
  const showMedia = Tag !== null && !broken
  const fail = () =>
    setFailed((was) => (source === file ? { ...was, file: true } : { ...was, output: output?.url }))

  useEffect(() => {
    const el = media.current
    if (!el || !showMedia) return
    const url = URL.createObjectURL(source)
    // iOS paints a poster frame only when asked for a time past zero.
    el.src = Tag === 'video' ? `${url}#t=0.1` : url
    return () => {
      el.removeAttribute('src')
      // Stops a video's pending reads, which would fail once the URL is gone.
      if (Tag === 'video') el.load()
      revokeLater(url)
    }
  }, [source, Tag, showMedia])

  return (
    <span className={styles.thumb} aria-hidden>
      {showMedia ? (
        <Tag
          key={Tag}
          ref={media}
          onError={fail}
          {...(Tag === 'video'
            ? {
                muted: true,
                playsInline: true,
                preload: 'metadata',
                // Sound it can play, but no picture.
                onLoadedMetadata: () => media.current?.videoWidth === 0 && fail(),
              }
            : {})}
        />
      ) : kind === 'video' ? (
        <Film size={20} strokeWidth={1.5} />
      ) : format === 'pdf' ? (
        <PdfPage file={file} name={format.toUpperCase()} />
      ) : (
        format.toUpperCase()
      )}
    </span>
  )
}
