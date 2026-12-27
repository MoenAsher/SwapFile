import { expect, it } from 'vitest'
import { judge, SAFARI_CRASH, type Outcome, type Verdict } from '../support/known-issues'

const CRASH: Outcome = {
  browser: 'webkit',
  tags: [SAFARI_CRASH],
  crashed: true,
  status: 'failed',
  expected: 'passed',
}

it.each<[string, Partial<Outcome>, Verdict]>([
  ['a crash in a WebKit re-encode', {}, 'known'],
  ['one that ran into the time limit', { status: 'timedOut' }, 'known'],
  ['a wrong result in the same test', { crashed: false }, 'failed'],
  ['a crash in a test that only copies', { tags: [] }, 'failed'],
  ['a crash in Chromium', { browser: 'chromium' }, 'failed'],
  ['a pass', { crashed: false, status: 'passed' }, 'passed'],
  ['a skip', { crashed: false, status: 'skipped' }, 'skipped'],
])('judges %s', (_name, change, verdict) => {
  expect(judge({ ...CRASH, ...change })).toBe(verdict)
})
