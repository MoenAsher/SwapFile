// Contract between the PDF engine and everything that uses it.
//
// Two halves. The editor (pdf-lib, in our worker) takes documents apart and builds them. The viewer
// (pdf.js, with its own worker) draws pages. Neither may reach Home.
import type { PageRange } from '../../lib/pageRanges'

export const ENCRYPTED = 'This PDF is password-protected. Unlocking is not supported.'
export const ALREADY_SMALL = 'Already well compressed.'
export const TEXT_LOST = 'Text will no longer be selectable'

export interface PdfRunOptions {
  signal: AbortSignal
  /** 0 to 100, and never goes back. */
  onProgress: (percent: number) => void
}

export type SplitMode =
  /** One file per range. */
  | { by: 'ranges'; ranges: PageRange[] }
  /** The last file may have fewer. */
  | { by: 'every'; pages: number }

/** One of several files made from one PDF. */
export interface PdfPart {
  /** For the file name: "1-3", or "5" for a single page. */
  label: string
  blob: Blob
}

/** Quarter turns clockwise, on top of any turn the page already has. */
export type Turn = 0 | 90 | 180 | 270

/** One page of the result, in order. A page left out is deleted. */
export interface PagePlan {
  /** Its number in the source, from 1. */
  page: number
  turn: Turn
}

export interface FromImagesSettings {
  /** `fit` makes each page the size of its picture. */
  size: 'fit' | 'a4' | 'letter'
  margin: 'none' | 'small'
}

export type NumberPosition = `${'top' | 'bottom'}-${'left' | 'center' | 'right'}`

export interface PageNumberSettings {
  position: NumberPosition
  /** The number on the first page. */
  start: number
  /** Points. */
  fontSize: number
}

export interface WatermarkSettings {
  text: string
  /** 0.05 to 1. */
  opacity: number
  /** Degrees anticlockwise, -90 to 90. */
  rotation: number
  /** Points. */
  fontSize: number
  /** Null marks every page. */
  ranges: PageRange[] | null
}

export interface ToImagesSettings {
  format: 'jpg' | 'png'
  /** 1 is 72 pixels to the inch, so an A4 page at 2 is 1190x1684. */
  scale: 1 | 2 | 3
}

export interface StrongSettings {
  dpi: 96 | 150 | 200
}

export interface PageImage {
  page: number
  blob: Blob
}

export interface PdfResult {
  blob: Blob
  /** One plain sentence for the file row. */
  note?: string
}

export const DEFAULT_FROM_IMAGES: FromImagesSettings = { size: 'a4', margin: 'small' }
export const DEFAULT_PAGE_NUMBERS: PageNumberSettings = {
  position: 'bottom-center',
  start: 1,
  fontSize: 12,
}
export const DEFAULT_WATERMARK: WatermarkSettings = {
  text: '',
  opacity: 0.3,
  rotation: 45,
  fontSize: 48,
  ranges: null,
}
export const DEFAULT_TO_IMAGES: ToImagesSettings = { format: 'jpg', scale: 2 }
export const DEFAULT_STRONG: StrongSettings = { dpi: 150 }

/**
 * Every call rejects with ConversionError (ENCRYPTED for a protected PDF, UNREADABLE for a damaged
 * one), or with an AbortError DOMException when `signal` aborts. Calls queue up and run one at a
 * time. The engine stays usable after a failure or a cancel.
 */
export interface PdfEditor {
  pageCount(file: File, signal?: AbortSignal): Promise<number>
  merge(files: File[], options: PdfRunOptions): Promise<PdfResult>
  split(file: File, mode: SplitMode, options: PdfRunOptions): Promise<PdfPart[]>
  organize(file: File, pages: PagePlan[], options: PdfRunOptions): Promise<PdfResult>
  /** Any picture the Pictures page takes, HEIC included. One page each, in order. */
  fromImages(
    images: File[],
    settings: FromImagesSettings,
    options: PdfRunOptions,
  ): Promise<PdfResult>
  addPageNumbers(
    file: File,
    settings: PageNumberSettings,
    options: PdfRunOptions,
  ): Promise<PdfResult>
  watermark(file: File, settings: WatermarkSettings, options: PdfRunOptions): Promise<PdfResult>
  /** Never bigger than the original: that comes back instead, with ALREADY_SMALL as the note. */
  compressLight(file: File, options: PdfRunOptions): Promise<PdfResult>
  /** Stops everything. The editor can't be used afterwards. */
  dispose(): void
}

/** An open PDF, for looking at. Close it, or its memory stays in use. */
export interface PdfView {
  readonly pageCount: number
  /** Points, as shown: after the page's own turn. */
  pageSize(page: number): Promise<{ width: number; height: number }>
  /**
   * Draws a page into the canvas and sets its size, with the longest side `maxEdge` pixels. Aborting
   * frees the canvas. Thumbnails wait their turn, so asking for many is fine.
   */
  renderThumb(
    page: number,
    canvas: HTMLCanvasElement,
    maxEdge: number,
    signal?: AbortSignal,
  ): Promise<void>
  close(): void
}

/** Fails like PdfEditor does. */
export interface PdfViewer {
  open(file: File, signal?: AbortSignal): Promise<PdfView>
  toImages(file: File, settings: ToImagesSettings, options: PdfRunOptions): Promise<PageImage[]>
  /** Pages become pictures. Like compressLight, never bigger than the original. */
  compressStrong(file: File, settings: StrongSettings, options: PdfRunOptions): Promise<PdfResult>
  /** Stops everything and closes every open PDF. */
  dispose(): void
}

/** Exported from `engines/pdf/editor.ts` and `engines/pdf/viewer.ts`. */
export type CreatePdfEditor = () => PdfEditor
export type CreatePdfViewer = () => PdfViewer
