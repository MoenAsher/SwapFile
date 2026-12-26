declare module 'piexifjs' {
  export type Ifd = Record<number, unknown>
  export interface ExifData {
    '0th'?: Ifd
    Exif?: Ifd
    GPS?: Ifd
    Interop?: Ifd
    '1st'?: Ifd
    thumbnail?: string | null
  }
  /** Data is passed around as binary strings, one character per byte. */
  const piexif: {
    load(data: string): ExifData
    dump(data: ExifData): string
    insert(exif: string, jpeg: string): string
    ImageIFD: Record<string, number>
    ExifIFD: Record<string, number>
    GPSIFD: Record<string, number>
  }
  export default piexif
}
