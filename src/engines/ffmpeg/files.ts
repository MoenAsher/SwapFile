import type { FFFSType } from '@ffmpeg/ffmpeg'
import { FFMPEG_CORE_VERSION } from '../../config'
import { ConversionError, UNREADABLE } from '../../lib/errors'
import type { FFmpegCore } from './loader'
import { INPUT_PATH } from './types'

const INPUT_DIR = INPUT_PATH.slice(0, INPUT_PATH.lastIndexOf('/'))
const INPUT_NAME = INPUT_PATH.slice(INPUT_DIR.length + 1)
const CHUNK = 4 * 1024 * 1024
/** Core 0.12 can only hand over the whole file, and leaks it if opened first. */
const READS_PIECES = !FFMPEG_CORE_VERSION.startsWith('0.12')

export interface Input {
  /** False when the file had to be copied into memory. */
  mounted: boolean
  release(): Promise<unknown>
}

/** Puts the file at INPUT_PATH, mounted where possible so that it isn't copied. */
export async function openInput(ffmpeg: FFmpegCore, file: File): Promise<Input> {
  // They are already there when the core has been used before.
  await ffmpeg.createDir(INPUT_DIR).catch(() => {})
  await ffmpeg.createDir('/out').catch(() => {})
  try {
    const mounted = await ffmpeg.mount(
      'WORKERFS' as FFFSType,
      { blobs: [{ name: INPUT_NAME, data: file }] },
      INPUT_DIR,
    )
    if (mounted) return { mounted: true, release: () => ffmpeg.unmount(INPUT_DIR) }
  } catch {
    // Copy it instead.
  }
  await ffmpeg.writeFile(INPUT_PATH, new Uint8Array(await file.arrayBuffer()))
  return { mounted: false, release: () => ffmpeg.deleteFile(INPUT_PATH) }
}

/** Reads in pieces, so that no single buffer has to hold the whole output. */
async function readPieces(ffmpeg: FFmpegCore, path: string): Promise<Blob[]> {
  const parts: Blob[] = []
  const fd = await ffmpeg.open(path, 'r')
  for (;;) {
    const chunk = await ffmpeg.read(fd, CHUNK)
    if (!chunk.length) break
    parts.push(new Blob([chunk as Uint8Array<ArrayBuffer>]))
  }
  await ffmpeg.close(fd)
  return parts
}

export async function readOutput(ffmpeg: FFmpegCore, path: string, type: string): Promise<Blob> {
  const parts = READS_PIECES
    ? await readPieces(ffmpeg, path)
    : [(await ffmpeg.readFile(path)) as Uint8Array<ArrayBuffer>]
  const output = new Blob(parts, { type })
  if (!output.size) throw new ConversionError(UNREADABLE, 'The output was empty.')
  return output
}
