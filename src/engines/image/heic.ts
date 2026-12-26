/** libheif applies the file's rotation itself, so the bitmap is already upright. */
export async function loadHeicDecoder(): Promise<(blob: Blob) => Promise<ImageBitmap>> {
  // The default build needs `unsafe-eval`, which our CSP refuses.
  const { heicTo } = await import('heic-to/csp')
  return (blob) => heicTo({ blob, type: 'bitmap' })
}

const PICTURE_TYPES = ['hvc1', 'av01', 'avc1', 'jpeg', 'grid', 'iden', 'iovl']
/** Pictures built out of other items, whose parts are not pictures of their own. */
const DERIVED = ['grid', 'iden', 'iovl', 'tmap']

interface Box {
  type: string
  start: number
  end: number
}

function boxes(view: DataView, start: number, end: number): Box[] {
  const found: Box[] = []
  let at = start
  while (at + 8 <= end) {
    let size = view.getUint32(at)
    let header = 8
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8))
      header = 16
    } else if (size === 0) size = end - at
    if (size < header) break
    found.push({ type: fourCC(view, at + 4), start: at + header, end: Math.min(at + size, end) })
    at += size
  }
  return found
}

function fourCC(view: DataView, at: number): string {
  return String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)))
}

/**
 * How many separate pictures the file holds. Thumbnails, depth and gain maps, and the
 * tiles of a grid don't count. The decoder can't say, so this reads the HEIF `meta` box.
 */
export function countPictures(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  try {
    const meta = boxes(view, 0, view.byteLength).find((b) => b.type === 'meta')
    if (!meta) return 1
    // `meta`, `pitm`, `iinf`, `infe` and `iref` open with a version byte and three flag bytes.
    const children = boxes(view, meta.start + 4, meta.end)
    const id = (at: number, wide: boolean) => (wide ? view.getUint32(at) : view.getUint16(at))

    let primary: number | undefined
    const pictures = new Set<number>()
    const types = new Map<number, string>()
    const parts = new Set<number>()

    for (const box of children) {
      const wide = view.getUint8(box.start) > 0
      if (box.type === 'pitm') primary = id(box.start + 4, wide)
      if (box.type !== 'iinf') continue
      for (const item of boxes(view, box.start + (wide ? 8 : 6), box.end)) {
        const version = view.getUint8(item.start)
        if (item.type !== 'infe' || version < 2) continue
        const long = version > 2
        const itemId = id(item.start + 4, long)
        const type = fourCC(view, item.start + (long ? 10 : 8))
        types.set(itemId, type)
        const hidden = (view.getUint8(item.start + 3) & 1) === 1
        if (!hidden && PICTURE_TYPES.includes(type)) pictures.add(itemId)
      }
    }

    for (const box of children) {
      if (box.type !== 'iref') continue
      const wide = view.getUint8(box.start) > 0
      const step = wide ? 4 : 2
      for (const ref of boxes(view, box.start + 4, box.end)) {
        const from = id(ref.start, wide)
        if (ref.type === 'thmb' || ref.type === 'auxl') parts.add(from)
        if (ref.type !== 'dimg' || !DERIVED.includes(types.get(from) ?? '')) continue
        const count = view.getUint16(ref.start + step)
        for (let i = 0; i < count; i++) parts.add(id(ref.start + step + 2 + i * step, wide))
      }
    }

    for (const part of parts) pictures.delete(part)
    if (primary !== undefined) pictures.add(primary)
    return Math.max(1, pictures.size)
  } catch {
    // A box that runs off the end: the decoder will judge the file.
    return 1
  }
}
