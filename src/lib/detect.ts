import { splitName } from './filenames'

export type FileKind = 'video' | 'image' | 'pdf' | 'audio'
export interface Detected {
  kind: FileKind | 'unknown'
  /** Lowercase format name, e.g. "mts", "heic", "pdf". */
  format: string
}

const BY_EXT: Record<string, FileKind> = {
  ...from('video', 'mts m2ts mp4 mov mkv avi webm 3gp m4v mpg mpeg'),
  ...from('image', 'heic heif jpg jpeg png webp avif gif bmp svg'),
  ...from('audio', 'mp3 wav m4a aac ogg opus flac ac3 amr wma'),
  pdf: 'pdf',
}

function from(kind: FileKind, exts: string): Record<string, FileKind> {
  return Object.fromEntries(exts.split(' ').map((e) => [e, kind]))
}

/** Phones sometimes hand over files with no useful name, so MIME type is the last resort. */
const BY_MIME: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/3gpp': '3gp',
  'video/mp2t': 'mts',
  'image/heic': 'heic',
  'image/heif': 'heic',
  'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/amr': 'amr',
  'application/pdf': 'pdf',
}

const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs']

function hasSyncBytes(b: Uint8Array, offset: number, size: number): boolean {
  return b.length > offset + size && b[offset] === 0x47 && b[offset + size] === 0x47
}

/** Identifies a format from the first bytes. `ext` only settles genuine ambiguities. */
export function sniff(b: Uint8Array, ext = ''): string | null {
  const text = (start: number, end: number) => String.fromCharCode(...b.subarray(start, end))
  const starts = (...bytes: number[]) =>
    b.length >= bytes.length && bytes.every((v, i) => b[i] === v)
  const isAudioExt = BY_EXT[ext] === 'audio'

  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'png'
  if (starts(0xff, 0xd8, 0xff)) return 'jpg'
  if (text(0, 4) === 'GIF8') return 'gif'

  if (text(4, 8) === 'ftyp') {
    const size = Math.min(((b[2] ?? 0) << 8) | (b[3] ?? 0), b.length)
    const major = text(8, 12)
    const brands = [major]
    for (let i = 16; i + 4 <= size; i += 4) brands.push(text(i, i + 4))
    if (brands.some((x) => x === 'avif' || x === 'avis')) return 'avif'
    if (brands.some((x) => HEIC_BRANDS.includes(x)) || major === 'mif1' || major === 'msf1')
      return 'heic'
    if (major === 'M4A ' || major === 'M4B ') return 'm4a'
    if (major === 'qt  ') return 'mov'
    if (major.startsWith('3g')) return '3gp'
    if (major.startsWith('M4V')) return 'm4v'
    return ext === 'm4a' ? 'm4a' : 'mp4'
  }

  if (text(0, 4) === 'RIFF') {
    const form = text(8, 12)
    if (form === 'WEBP') return 'webp'
    if (form === 'WAVE') return 'wav'
    if (form === 'AVI ') return 'avi'
  }

  // Camera files put a 4-byte timestamp before each 188-byte packet; broadcast ones do not.
  if (hasSyncBytes(b, 4, 192)) return ext === 'm2ts' ? 'm2ts' : 'mts'
  if (hasSyncBytes(b, 0, 188)) return 'mts'

  if (starts(0x1a, 0x45, 0xdf, 0xa3)) return text(0, 64).includes('webm') ? 'webm' : 'mkv'
  if (starts(0, 0, 1, 0xba) || starts(0, 0, 1, 0xb3)) return 'mpg'

  if (text(0, 4) === 'OggS') return text(0, 64).includes('OpusHead') ? 'opus' : 'ogg'
  if (text(0, 4) === 'fLaC') return 'flac'
  if (text(0, 5) === '#!AMR') return 'amr'
  if (text(0, 3) === 'ID3') return isAudioExt ? ext : 'mp3'
  if (starts(0x0b, 0x77)) return 'ac3'
  if (starts(0x30, 0x26, 0xb2, 0x75)) return ext === 'wma' ? 'wma' : null
  if (b[0] === 0xff && ((b[1] ?? 0) & 0xf6) === 0xf0) return 'aac'
  if (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0 && ((b[1] ?? 0) & 0x06) !== 0) return 'mp3'

  const head = text(0, 1024)
  if (head.includes('%PDF-')) return 'pdf'
  if (/<svg[\s>]/i.test(head)) return 'svg'
  if (text(0, 2) === 'BM' && starts(0x42, 0x4d) && b[6] === 0 && b[7] === 0) return 'bmp'
  return null
}

export async function detectFile(file: File): Promise<Detected> {
  const { ext } = splitName(file.name)
  let bytes = new Uint8Array()
  try {
    bytes = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  } catch {
    // Unreadable here: fall through to the name, and let conversion report the real error.
  }
  const format = sniff(bytes, ext) ?? (ext in BY_EXT ? ext : BY_MIME[file.type.toLowerCase()])
  const kind = format ? BY_EXT[format] : undefined
  return format && kind ? { kind, format } : { kind: 'unknown', format: ext }
}
