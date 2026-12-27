// Reading JPG and PNG bytes: which way up a picture is, and what else is in the file.

/** The Orientation tag of a TIFF block, which is how Exif stores it. 1 is upright. */
function tiffOrientation(tiff: Uint8Array): number {
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  try {
    const little = view.getUint16(0) === 0x4949
    const directory = view.getUint32(4, little)
    const count = view.getUint16(directory, little)
    for (let i = 0; i < count; i++) {
      const entry = directory + 2 + i * 12
      if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little)
    }
  } catch {
    // Damaged tags: browsers show such a picture as it is stored, and so does this.
  }
  return 1
}

const startsWith = (bytes: Uint8Array, at: number, text: string) =>
  [...text].every((character, i) => bytes[at + i] === character.charCodeAt(0))

export interface Jpeg {
  orientation: number
  /** 4 means CMYK. */
  components: number
  /**
   * The picture alone: no Exif, XMP, comments or anything appended after it, any of which can say
   * where it was taken. Only what a decoder needs to get the colours right is kept.
   * Null when the segments can't be followed to the picture data.
   */
  bare: Uint8Array<ArrayBuffer> | null
}

export function readJpeg(bytes: Uint8Array): Jpeg {
  const parts = [bytes.subarray(0, 2)]
  let orientation = 1
  let components = 3
  let at = 2
  let frame = false
  let scan = false
  while (at + 1 < bytes.length) {
    const marker = bytes[at + 1] ?? 0
    // Padding, or stray bytes between segments: decoders skip on to the next marker.
    if (bytes[at] !== 0xff || marker === 0xff || marker === 0) {
      at++
      continue
    }
    // Markers that stand alone, with no length after them.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2
      continue
    }
    // The end. Phones append further pictures and videos after it.
    if (marker === 0xd9) {
      parts.push(bytes.subarray(at, at + 2))
      break
    }
    const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0)
    let end = at + 2 + length
    if (length < 2 || end > bytes.length) break
    if (marker === 0xe1 && startsWith(bytes, at + 4, 'Exif\0\0'))
      orientation = tiffOrientation(bytes.subarray(at + 10, end))
    // Start of frame, apart from the three markers in that range that are something else.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      components = bytes[at + 9] ?? 3
      frame = true
    }
    const keep =
      marker === 0xe0
        ? startsWith(bytes, at + 4, 'JFIF\0')
        : marker === 0xe2
          ? startsWith(bytes, at + 4, 'ICC_PROFILE\0')
          : marker === 0xee || !((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe)
    // A scan is followed by its data, which runs up to the next marker that isn't part of it.
    if (marker === 0xda) {
      scan = frame && end < bytes.length
      while (end < bytes.length) {
        const next = bytes[end + 1] ?? 0
        if (bytes[end] === 0xff && next !== 0 && next !== 0xff && (next < 0xd0 || next > 0xd7))
          break
        end++
      }
    }
    if (keep) parts.push(bytes.subarray(at, end))
    at = end
  }
  const bare = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let offset = 0
  for (const part of parts) {
    bare.set(part, offset)
    offset += part.length
  }
  return { orientation, components, bare: scan ? bare : null }
}

/** From the eXIf chunk, which browsers obey. */
export function pngOrientation(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 8; at + 8 <= bytes.length; at += 12 + view.getUint32(at))
    if (startsWith(bytes, at + 4, 'eXIf'))
      return tiffOrientation(bytes.subarray(at + 8, at + 8 + view.getUint32(at)))
  return 1
}
