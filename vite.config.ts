import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

/** Serves the real Cloudflare headers locally, so tests run under the shipped CSP. */
function siteHeaders(): Record<string, string> {
  const block = readFileSync('public/_headers', 'utf8').split(/\n(?=\/)/)[0] ?? ''
  const headers = Object.fromEntries(
    block
      .split('\n')
      .slice(1)
      .filter((line) => line.includes(':'))
      .map((line) => {
        const at = line.indexOf(':')
        return [line.slice(0, at).trim(), line.slice(at + 1).trim()]
      }),
  )
  if (process.env.NO_ISOLATION) {
    delete headers['Cross-Origin-Opener-Policy']
    delete headers['Cross-Origin-Embedder-Policy']
  }
  return headers
}

const headers = siteHeaders()
// The dev server injects inline scripts, which the shipped CSP rightly blocks.
const devHeaders = { ...headers }
delete devHeaders['Content-Security-Policy']

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  // jSquash finds its .wasm files relative to its own modules, so it can't be pre-bundled.
  // The rest is listed so the dev server doesn't reload mid-test on discovering it.
  optimizeDeps: {
    exclude: ['@jsquash/avif', '@jsquash/webp'],
    include: ['comlink', 'heic-to/csp', 'piexifjs'],
  },
  server: { headers: devHeaders },
  preview: { headers },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
})
