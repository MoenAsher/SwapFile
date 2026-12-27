import { defineConfig, devices } from '@playwright/test'

// Worktrees set E2E_PORT so that parallel runs don't share servers.
const PORT = Number(process.env.E2E_PORT ?? 4173)
const ISOLATED = `http://localhost:${PORT}`
const PLAIN = `http://localhost:${PORT + 1}`
/** Dev server: engine tests import source modules straight into a page. */
const SOURCE = `http://localhost:${PORT + 2}`
const { defaultBrowserType: _a, ...pixel } = devices['Pixel 7']
const { defaultBrowserType: _b, ...iphone } = devices['iPhone 14']

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/support/ffmpeg-core.ts',
  reporter: './tests/support/reporter.ts',
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
  // Most tests are about the pages. Those about the service worker let it in themselves.
  use: { serviceWorkers: 'block' },
  projects: [
    {
      name: 'android',
      use: {
        ...pixel,
        browserName: 'chromium',
        viewport: { width: 360, height: 780 },
        baseURL: ISOLATED,
      },
    },
    {
      name: 'iphone',
      use: {
        ...iphone,
        browserName: 'webkit',
        viewport: { width: 390, height: 844 },
        baseURL: ISOLATED,
      },
    },
    {
      name: 'desktop',
      use: {
        browserName: 'chromium',
        viewport: { width: 1280, height: 800 },
        baseURL: ISOLATED,
      },
    },
    {
      name: 'no-isolation',
      use: {
        ...pixel,
        browserName: 'chromium',
        viewport: { width: 360, height: 780 },
        baseURL: PLAIN,
      },
    },
    {
      name: 'engine-chromium',
      testDir: 'tests/engine',
      use: { browserName: 'chromium', baseURL: SOURCE },
    },
    {
      name: 'engine-webkit',
      testDir: 'tests/engine',
      use: { browserName: 'webkit', baseURL: SOURCE },
    },
  ],
  webServer: [
    { command: `npx vite preview --port ${PORT} --strictPort --bypass-lock`, url: ISOLATED },
    {
      command: `npx vite preview --port ${PORT + 1} --strictPort --bypass-lock`,
      url: PLAIN,
      env: { NO_ISOLATION: '1' },
    },
    { command: `npx vite --port ${PORT + 2} --strictPort --bypass-lock`, url: SOURCE },
  ],
})
