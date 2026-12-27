import { test as base } from '@playwright/test'
import { PAGE_CRASH } from './known-issues'

export { expect, type Page } from '@playwright/test'

/** Notes on the test itself when one of its pages crashes, for the reporter to read. */
export const test = base.extend<{ crashes: void }>({
  crashes: [
    async ({ context }, use, info) => {
      context.on('page', (page) => {
        page.on('crash', () =>
          info.annotations.push({ type: PAGE_CRASH, description: page.url() }),
        )
        // Playwright starts to hold file pickers back a moment after something listens. A press
        // before that is lost, so it listens from the start.
        page.on('filechooser', () => {})
      })
      await use()
    },
    { auto: true },
  ],
})
