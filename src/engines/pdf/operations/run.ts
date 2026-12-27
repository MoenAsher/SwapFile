// Every operation by name, as the worker offers them.
import { ConversionError, UNREADABLE } from '../../../lib/errors'
import type {
  FromImagesSettings,
  PagePlan,
  PageNumberSettings,
  PdfPart,
  PdfResult,
  SplitMode,
  WatermarkSettings,
} from '../types'
import { compressLight } from './compress'
import { addPageNumbers, watermark } from './draw'
import { fromImages } from './images'
import { openPdf } from './load'
import { merge, organize, split } from './pages'

/** Errors lose their class and fields between threads, so results travel as plain data. */
export type Failure = { ok: false; message: string; log: string }

export type Converted = { ok: true; blob: Blob } | Failure

/** What an operation may ask of the page that started it. */
export interface Tools {
  onProgress(percent: number): void
  /** Has the image engine make one of the pictures into something pdf-lib can take. */
  convert(index: number, format: 'jpg' | 'png'): Promise<Converted>
}

/** What each operation takes and gives back. */
interface Operations {
  pageCount: [args: [file: File], value: number]
  merge: [args: [files: File[]], value: PdfResult]
  split: [args: [file: File, mode: SplitMode], value: PdfPart[]]
  organize: [args: [file: File, pages: PagePlan[]], value: PdfResult]
  fromImages: [args: [images: File[], settings: FromImagesSettings], value: PdfResult]
  addPageNumbers: [args: [file: File, settings: PageNumberSettings], value: PdfResult]
  watermark: [args: [file: File, settings: WatermarkSettings], value: PdfResult]
  compressLight: [args: [file: File], value: PdfResult]
}

export type Operation = keyof Operations
export type Args<K extends Operation> = Operations[K][0]
export type Value<K extends Operation> = Operations[K][1]
export type Reply<K extends Operation> = { ok: true; value: Value<K> } | Failure

const operations: {
  [K in Operation]: (tools: Tools, ...args: Args<K>) => Promise<Value<K>>
} = {
  pageCount: async (_tools, file) => (await openPdf(file)).getPageCount(),
  merge,
  split,
  organize,
  fromImages,
  addPageNumbers,
  watermark,
  compressLight,
}

export async function run<K extends Operation>(
  operation: K,
  args: Args<K>,
  tools: Tools,
): Promise<Reply<K>> {
  try {
    return { ok: true, value: await operations[operation](tools, ...args) }
  } catch (error) {
    return error instanceof ConversionError
      ? { ok: false, message: error.message, log: error.log }
      : { ok: false, message: UNREADABLE, log: String(error) }
  }
}
