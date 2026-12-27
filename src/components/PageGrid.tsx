import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, GripVertical, RotateCw, Trash2 } from 'lucide-react'
import type { Turn } from '../engines/pdf/types'
import type { GridPage, PageGridProps } from './contracts'
import styles from './PageGrid.module.css'
import { PageThumb } from './PageThumb'
import { moveItem, useReorder } from './useReorder'

const turned = (page: GridPage): GridPage => ({ ...page, turn: ((page.turn + 90) % 360) as Turn })

/** Thumbnails of a PDF's pages: select, reorder, turn, delete. */
export function PageGrid({ view, pages, onChange, disabled }: PageGridProps) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [message, setMessage] = useState('')
  const selected = new Set(pages.filter((p) => chosen.has(p.id)).map((p) => p.id))
  const selectAll = useRef<HTMLButtonElement>(null)
  /** What to focus once the change is on screen. */
  const refocus = useRef<() => HTMLElement | null | undefined>(undefined)

  /** False when the page can't go there. */
  function move(from: number, to: number) {
    if (disabled || to < 0 || to >= pages.length) return false
    setMessage(`Page ${pages[from]!.page} moved to position ${to + 1}.`)
    onChange(moveItem(pages, from, to))
    return true
  }
  const { listRef, dragging, over, start } = useReorder(
    pages.map((p) => p.id),
    move,
  )

  const button = (id: string, action: string) =>
    listRef.current?.querySelector<HTMLElement>(
      `[data-reorder="${CSS.escape(id)}"] [data-action="${action}"]`,
    )

  useLayoutEffect(() => {
    refocus.current?.()?.focus()
    refocus.current = undefined
  }, [pages])

  function step(index: number, by: 1 | -1) {
    const { id } = pages[index]!
    // Reordering moves the button in the document, which can drop the focus. Ask for it only when
    // something moves, or it would be taken at the next unrelated change.
    if (move(index, index + by)) refocus.current = () => button(id, by < 0 ? 'up' : 'down')
  }

  function remove(ids: ReadonlySet<string>, then: () => HTMLElement | null | undefined) {
    const left = pages.filter((p) => !ids.has(p.id))
    if (!left.length) return
    refocus.current = then
    // Or they would be selected again if they came back.
    setChosen(new Set([...chosen].filter((id) => !ids.has(id))))
    onChange(left)
  }

  const toggle = (id: string) => {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    setChosen(next)
  }

  return (
    <div className={styles.grid}>
      <div className={styles.tools}>
        <p className={styles.count}>
          {selected.size} of {pages.length} selected
        </p>
        <button
          type="button"
          ref={selectAll}
          className="button"
          disabled={disabled}
          onClick={() => setChosen(new Set(pages.map((p) => p.id)))}
        >
          Select all
        </button>
        <button
          type="button"
          className="button"
          disabled={disabled || !selected.size}
          onClick={() => {
            // This button is about to be disabled, which would drop the focus.
            selectAll.current!.focus()
            setChosen(new Set())
          }}
        >
          Clear
        </button>
        <button
          type="button"
          className="button"
          disabled={disabled || !selected.size}
          onClick={() => onChange(pages.map((p) => (selected.has(p.id) ? turned(p) : p)))}
        >
          Turn selected
        </button>
        <button
          type="button"
          className="button"
          disabled={disabled || !selected.size || selected.size === pages.length}
          onClick={() => remove(selected, () => selectAll.current)}
        >
          Delete selected
        </button>
      </div>
      <p className="visuallyHidden" aria-live="polite">
        {message}
      </p>
      <ol ref={listRef} className={styles.pages} aria-label="Pages">
        {pages.map((p, index) => (
          <li
            key={p.id}
            data-reorder={p.id}
            className={[
              styles.page,
              selected.has(p.id) && styles.selected,
              dragging === p.id && styles.dragging,
              over === p.id && dragging !== p.id && styles.over,
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <label className={styles.pick}>
              <PageThumb view={view} page={p.page} turn={p.turn} />
              <span className={styles.name}>
                <input
                  type="checkbox"
                  checked={selected.has(p.id)}
                  disabled={disabled}
                  onChange={() => toggle(p.id)}
                />
                Page {p.page}
              </span>
            </label>
            <div className={styles.controls}>
              {/* For pointers only: the keyboard has the two Move buttons. */}
              <span
                aria-hidden
                className={styles.handle}
                data-action="drag"
                onPointerDown={(e) => !disabled && start(p.id, e)}
              >
                <GripVertical size={20} strokeWidth={1.5} />
              </span>
              {/* aria-disabled at the ends, so that the focus stays on the page that got there. */}
              <button
                type="button"
                className="iconButton"
                data-action="up"
                aria-label={`Move page ${p.page} up`}
                aria-disabled={index === 0}
                disabled={disabled}
                onClick={() => step(index, -1)}
              >
                <ArrowUp size={20} strokeWidth={1.5} aria-hidden />
              </button>
              <button
                type="button"
                className="iconButton"
                data-action="down"
                aria-label={`Move page ${p.page} down`}
                aria-disabled={index === pages.length - 1}
                disabled={disabled}
                onClick={() => step(index, 1)}
              >
                <ArrowDown size={20} strokeWidth={1.5} aria-hidden />
              </button>
              <button
                type="button"
                className="iconButton"
                data-action="turn"
                aria-label={`Turn page ${p.page}`}
                disabled={disabled}
                onClick={() => onChange(pages.map((o) => (o.id === p.id ? turned(o) : o)))}
              >
                <RotateCw size={20} strokeWidth={1.5} aria-hidden />
              </button>
              <button
                type="button"
                className="iconButton"
                data-action="delete"
                aria-label={`Delete page ${p.page}`}
                disabled={disabled || pages.length === 1}
                onClick={() => {
                  const near = pages[index + 1] ?? pages[index - 1]
                  // The last page left can't be deleted, so its button can't take the focus.
                  const next = pages.length === 2 ? 'turn' : 'delete'
                  remove(new Set([p.id]), () => near && button(near.id, next))
                }}
              >
                <Trash2 size={20} strokeWidth={1.5} aria-hidden />
              </button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
