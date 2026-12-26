import { defineConfig, devices } from '@playwright/test'

const ISOLATED = 'http://localhost:4173'
const PLAIN = 'http://localhost:4174'
const { defaultBrowserType: _a, ...pixel } = devices['Pixel 7']
const { defaultBrowserType: _b, ...iphone } = devices['iPhone 14']

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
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
  ],
  webServer: [
    { command: 'npx vite preview --port 4173 --strictPort --bypass-lock', url: ISOLATED },
    {
      command: 'npx vite preview --port 4174 --strictPort --bypass-lock',
      url: PLAIN,
      env: { NO_ISOLATION: '1' },
    },
  ],
})
