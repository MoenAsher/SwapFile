import type { Job } from '../../queue/types'

/** "3:07", or "1:02:45" from an hour up. */
export function formatLength(seconds: number): string {
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor(total / 60) % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return hours ? `${hours}:${two(minutes)}:${two(total % 60)}` : `${minutes}:${two(total % 60)}`
}

/** The line a row gets about its file's length, holding its place until the engine has looked. */
export function lengthTag({ probe, status }: Job): string[] {
  if (!probe) return status === 'failed' ? [] : ['Not checked yet']
  return [probe.duration === null ? 'Length unknown' : formatLength(probe.duration)]
}
