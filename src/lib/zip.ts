export interface NamedBlob {
  name: string
  blob: Blob
}

/** Packs files into one .zip. Names must already be unique. */
export async function zipFiles(files: NamedBlob[]): Promise<Blob> {
  const { downloadZip } = await import('client-zip')
  return downloadZip(files.map(({ name, blob }) => ({ name, input: blob }))).blob()
}
