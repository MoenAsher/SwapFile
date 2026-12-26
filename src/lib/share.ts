import { splitName } from './filenames'
import type { NamedBlob } from './zip'

/** iOS only offers Photos when the shared file says what it is. */
const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  heic: 'image/heic',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  pdf: 'application/pdf',
  zip: 'application/zip',
}

/** How long a download's URL stays readable; slow phones ask for it well after the click. */
const REVOKE_AFTER_MS = 60_000

function toFile({ name, blob }: NamedBlob): File {
  const type = TYPES[splitName(name).ext] ?? (blob.type || 'application/octet-stream')
  return new File([blob], name, { type })
}

/** True when this device can share these files through its share sheet. */
export function canShareFiles(files: NamedBlob[]): boolean {
  if (files.length === 0 || !navigator.share || !navigator.canShare) return false
  return navigator.canShare({ files: files.map(toFile) })
}

/** Opens the share sheet. Call it directly from a tap. Closing the sheet is "cancelled". */
export async function shareFiles(files: NamedBlob[]): Promise<'shared' | 'cancelled' | 'failed'> {
  try {
    await navigator.share({ files: files.map(toFile) })
    return 'shared'
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError' ? 'cancelled' : 'failed'
  }
}

/** Downloads a file under the given name. */
export function saveFile({ name, blob }: NamedBlob): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
}
