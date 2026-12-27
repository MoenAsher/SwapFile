// Reports a run with the known Safari crash counted on its own, and keeps a log of its rate.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestError,
  TestResult,
} from '@playwright/test/reporter'
import { judge, PAGE_CRASH, SAFARI_CRASH, type Verdict } from './known-issues'

/** One line of JSON per run. Local only: git ignores it. */
const LOG = 'safari-crashes.log'

const nameOf = (test: TestCase) => test.titlePath().filter(Boolean).join(' > ')
const browserOf = (test: TestCase) => test.parent.project()?.use.browserName
const show = (error: TestError) =>
  [error.stack ?? error.message ?? error.value, error.snippet].filter(Boolean).join('\n')

export default class implements Reporter {
  private total = 0
  private finished = 0
  private errors = 0
  /** Runs of tests that could hit the crash, for the rate. */
  private exposed = 0
  private seen: Record<Verdict, string[]> = { passed: [], skipped: [], known: [], failed: [] }

  onBegin(_config: FullConfig, suite: Suite) {
    this.total = suite.allTests().length
    console.log(`Running ${this.total} tests`)
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const browser = browserOf(test)
    if (browser === 'webkit' && test.tags.includes(SAFARI_CRASH)) this.exposed++
    const verdict = judge({
      browser,
      tags: test.tags,
      crashed: result.annotations.some((a) => a.type === PAGE_CRASH),
      status: result.status,
      expected: test.expectedStatus,
    })
    this.seen[verdict].push(nameOf(test))
    this.finished++
    if (verdict === 'known') console.log(`Known Safari issue, page crashed: ${nameOf(test)}`)
    if (verdict === 'failed')
      console.log(
        `FAILED (${result.status}): ${nameOf(test)}\n${result.errors.map(show).join('\n')}`,
      )
    if (this.finished % 25 === 0) console.log(`${this.finished}/${this.total}`)
  }

  /** Problems outside any test, such as a server that didn't start. */
  onError(error: TestError) {
    this.errors++
    console.log(show(error))
  }

  async onEnd(result: FullResult): Promise<{ status: FullResult['status'] }> {
    const { passed, skipped, known, failed } = this.seen
    const list = (names: string[]) => names.map((name) => `\n    ${name}`).join('')
    console.log(`\n  ${passed.length} passed`)
    if (skipped.length) console.log(`  ${skipped.length} skipped`)
    if (this.exposed)
      console.log(
        `  ${known.length} known Safari issue (page crashed in ${known.length} of ${this.exposed} re-encode tests)${list(known)}`,
      )
    console.log(`  ${failed.length} failed${list(failed)}`)

    if (this.exposed) {
      const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' })
      const entry = {
        date: new Date().toISOString(),
        commit: commit.trim(),
        reEncodeTests: this.exposed,
        crashes: known.length,
        tests: known,
      }
      appendFileSync(LOG, `${JSON.stringify(entry)}\n`)
    }

    const unfinished = this.finished < this.total
    const onlyKnown = result.status === 'failed' && !failed.length && !this.errors && !unfinished
    return { status: onlyKnown ? 'passed' : result.status }
  }

  printsToStdio() {
    return true
  }
}
