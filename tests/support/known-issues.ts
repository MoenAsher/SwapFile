/**
 * WebKit sometimes crashes the page during a threaded re-encode, inside its own WebAssembly
 * compiler. Tests that re-encode there carry this tag, so that such a crash is reported apart from
 * real failures. They are never skipped or retried.
 */
export const SAFARI_CRASH = '@safari-crash'
export const PAGE_CRASH = 'page-crash'

export interface Outcome {
  browser: string | undefined
  tags: string[]
  /** Whether the page died, as opposed to showing the wrong thing. */
  crashed: boolean
  status: string
  expected: string
}

export type Verdict = 'passed' | 'skipped' | 'known' | 'failed'

/** Only a crash, in WebKit, in a test known to re-encode, is the known issue. */
export function judge({ browser, tags, crashed, status, expected }: Outcome): Verdict {
  if (status === 'skipped') return 'skipped'
  if (status === expected) return 'passed'
  return crashed && browser === 'webkit' && tags.includes(SAFARI_CRASH) ? 'known' : 'failed'
}
