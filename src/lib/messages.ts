import type { Toast } from '../components/contracts'
import type { RunSummary } from '../queue/contracts'

/** Names a refused file, or counts them when there are several. */
export function rejectedMessage(names: string[], where?: string): string {
  const place = where ? `"${where}"` : 'Recast'
  return names.length === 1
    ? `${names[0]} isn't a type ${place} can use.`
    : `${names.length} files aren't a type ${place} can use.`
}

export function countFiles(n: number): string {
  return `${n} ${n === 1 ? 'file' : 'files'}`
}

/** What to say when a run ends, or nothing when it converted nothing and failed nothing. */
export function runToast({ done, failed }: RunSummary): Toast | null {
  const ready = `${countFiles(done)} ready.`
  if (failed) {
    const lost = `${countFiles(failed)} couldn't be converted.`
    return {
      tone: 'error',
      title: done ? 'Some files failed' : 'Conversion failed',
      body: done ? `${lost} ${ready}` : lost,
    }
  }
  return done ? { tone: 'info', title: 'Conversion complete', body: ready } : null
}
