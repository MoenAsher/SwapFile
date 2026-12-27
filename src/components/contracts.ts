// Props for the shared chrome components. Types only.
import type { ReactNode } from 'react'
import type { PagePlan, PdfView } from '../engines/pdf/types'
import type { Job } from '../queue/types'

export interface AppWindowProps {
  /** Shown in the title bar as the page's h1. */
  title: string
  /** Omit a handler to leave out its title bar button. */
  onClose?: () => void
  onMinimise?: () => void
  minimised?: boolean
  children: ReactNode
}

export interface TaskbarProps {
  /** Start-style button, plus any secondary buttons. */
  children: ReactNode
  /** Short tray text such as "Fast mode". Leave out when there is nothing true to say. */
  status?: string
  /** Date.now() at the start of the run. The tray shows an elapsed timer while this is set. */
  runningSince?: number
}

export interface SegmentedProgressProps {
  /** 0 to 100, or null while the amount is unknown. */
  value: number | null
  label: string
}

export interface GroupBoxProps {
  label: string
  children: ReactNode
}

export interface MessageDialogProps {
  open: boolean
  title: string
  tone: 'info' | 'warning'
  children: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  onConfirm: () => void
  /** Omit for a message that only needs OK. */
  onCancel?: () => void
}

export interface Toast {
  tone: 'info' | 'error'
  title: string
  body: string
  /** A button under the text. A toast that has one stays until it is dismissed. */
  action?: { label: string; onSelect: () => void }
}
/** Exported from `components/toasts.ts`. Info closes after 4 s, errors stay until dismissed. */
export type ShowToast = (toast: Toast) => void

export interface FileRowProps {
  job: Job
  onRemove: () => void
  /** Extra line under the file details, e.g. an engine note. */
  note?: string
  /** Buttons for a finished file: Save, Share, Preview. */
  actions?: ReactNode
}

/** A page in the grid. The id stays with it when it moves. */
export interface GridPage extends PagePlan {
  id: string
}

/** Thumbnails of a PDF's pages: select, reorder, turn, delete. Holds no pages of its own. */
export interface PageGridProps {
  view: PdfView
  pages: GridPage[]
  onChange: (pages: GridPage[]) => void
  /** While a result is being made. */
  disabled?: boolean
}
