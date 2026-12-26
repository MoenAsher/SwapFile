export interface NamedBlob {
  name: string
  blob: Blob
}

/** Packs files into one .zip. Names must already be unique. */
export function zipFiles(_files: NamedBlob[]): Promise<Blob> {
  throw new Error('Not built yet')
}
