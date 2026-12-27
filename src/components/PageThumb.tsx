import { useEffect, useRef, useState } from 'react'
import type { PagePlan, PdfView } from '../engines/pdf/types'
import styles from './PageThumb.module.css'

/** How far off screen a page is still drawn. Further away, its picture is freed. */
const NEAR = '100% 0px'

/** One page's picture, drawn only while it is near the screen. Turning it doesn't draw it again. */
export function PageThumb({ view, page, turn }: { view: PdfView } & PagePlan) {
  const box = useRef<HTMLSpanElement>(null)
  const sheet = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  const [size, setSize] = useState<{ width: number; height: number }>()

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => setNear(entries.at(-1)!.isIntersecting),
      { rootMargin: NEAR },
    )
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!near) return
    const stop = new AbortController()
    // A new canvas each time, so that a drawing being cancelled can't touch the next one.
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 0
    sheet.current!.append(canvas)
    const pixels = Math.round(box.current!.clientWidth * Math.min(window.devicePixelRatio, 2))
    // A page that can't be drawn stays blank, with its number under it.
    view.pageSize(page).then(
      (s) => !stop.signal.aborted && setSize(s),
      () => {},
    )
    view.renderThumb(page, canvas, pixels, stop.signal).catch(() => {})
    return () => {
      stop.abort()
      canvas.width = canvas.height = 0
      canvas.remove()
    }
  }, [view, page, near])

  // The longer side fills the square box, so it still fits after a quarter turn.
  const longest = size ? Math.max(size.width, size.height) : 0
  return (
    <span ref={box} className={styles.box}>
      <span
        ref={sheet}
        className={styles.sheet}
        data-sheet={page}
        style={{
          ...(size && {
            width: `${(size.width / longest) * 100}%`,
            height: `${(size.height / longest) * 100}%`,
          }),
          transform: `rotate(${turn}deg)`,
        }}
      />
    </span>
  )
}
