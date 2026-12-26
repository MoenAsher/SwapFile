import type { NamedBlob } from './zip'

/** True when this device can share these files through its share sheet. */
export function canShareFiles(_files: NamedBlob[]): boolean {
  throw new Error('Not built yet')
}

/** Opens the share sheet. Call it directly from a tap. Closing the sheet is "cancelled". */
export function shareFiles(_files: NamedBlob[]): Promise<'shared' | 'cancelled' | 'failed'> {
  throw new Error('Not built yet')
}

/** Downloads a file under the given name. */
export function saveFile(_file: NamedBlob): void {
  throw new Error('Not built yet')
}
