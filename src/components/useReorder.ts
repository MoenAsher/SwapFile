import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

/** The list with the item at `from` moved to `to`. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** How close to the top or bottom of the screen the page starts to scroll. */
const EDGE = 80
const SPEED = 12

/**
 * Dragging the items of a list into a new order, with a mouse, pen or finger. Dragging alone is
 * not enough for the keyboard: give the list Move up and Move down buttons as well.
 *
 *   const { listRef, dragging, over, start } = useReorder(files.map((f) => f.id), (from, to) =>
 *     setFiles(moveItem(files, from, to)))
 *   <ul ref={listRef}>
 *     <li data-reorder={file.id}>
 *       <span aria-hidden onPointerDown={(e) => start(file.id, e)}>…</span>
 *
 * Give the handle `touch-action: none`, so that a finger on it drags and doesn't scroll. Use
 * `dragging` and `over` (ids) to show what is being moved and where it would land.
 */
export function useReorder(ids: readonly string[], onMove: (from: number, to: number) => void) {
  const listRef = useRef<HTMLUListElement & HTMLOListElement>(null)
  const [state, setState] = useState<{ dragging: string; over: string } | null>(null)
  const latest = useRef({ ids, onMove })
  useEffect(() => {
    latest.current = { ids, onMove }
  })
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])

  function start(id: string, event: ReactPointerEvent) {
    if (event.button !== 0 || stop.current) return
    // No text selection while dragging.
    event.preventDefault()
    const pointer = event.pointerId
    let at = { x: event.clientX, y: event.clientY }
    let over = id
    let frame = 0

    const find = () => {
      const item = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-reorder]')
      if (!item || !listRef.current?.contains(item)) return
      over = item.dataset.reorder!
      setState({ dragging: id, over })
    }
    // A finger on the handle can't scroll, so the page scrolls by itself near its edges.
    const scroll = () => {
      const by = at.y < EDGE ? -SPEED : at.y > window.innerHeight - EDGE ? SPEED : 0
      if (by) {
        window.scrollBy(0, by)
        find()
      }
      frame = requestAnimationFrame(scroll)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return
      at = { x: e.clientX, y: e.clientY }
      find()
    }
    const end = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', drop)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', escape)
      stop.current = undefined
      setState(null)
    }
    const drop = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return
      move(e)
      end()
      const from = latest.current.ids.indexOf(id)
      const to = latest.current.ids.indexOf(over)
      if (from >= 0 && to >= 0 && from !== to) latest.current.onMove(from, to)
    }
    const cancel = (e: PointerEvent) => {
      if (e.pointerId === pointer) end()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') end()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', drop)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', escape)
    stop.current = end
    setState({ dragging: id, over })
    frame = requestAnimationFrame(scroll)
  }

  return {
    listRef,
    dragging: state?.dragging,
    over: state?.over,
    /** For the handle's onPointerDown. */
    start,
  }
}
