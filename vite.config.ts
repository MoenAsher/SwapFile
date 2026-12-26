import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** Path pattern to headers, from the file Cloudflare reads. */
function siteHeaders(): [pattern: string, headers: Record<string, string>][] {
  return readFileSync('public/_headers', 'utf8')
    .split(/\n(?=\/)/)
    .map((block) => {
      const [pattern = '', ...lines] = block.trim().split('\n')
      const headers: Record<string, string> = {}
      for (const line of lines) {
        const at = line.indexOf(':')
        if (at > 0) headers[line.slice(0, at).trim()] = line.slice(at + 1).trim()
      }
      if (process.env.NO_ISOLATION) {
        delete headers['Cross-Origin-Opener-Policy']
        delete headers['Cross-Origin-Embedder-Policy']
      }
      return [pattern, headers]
    })
}

/** Previews the build under the shipped headers, so tests meet the real CSP and caching. */
function cloudflareHeaders(): Plugin {
  return {
    name: 'cloudflare-headers',
    configurePreviewServer(server) {
      const rules = siteHeaders()
      server.middlewares.use((req, res, next) => {
        for (const [pattern, headers] of rules)
          if (req.url?.startsWith(pattern.replace('*', '')))
            for (const [name, value] of Object.entries(headers)) res.setHeader(name, value)
        next()
      })
    },
  }
}

// The dev server injects inline scripts, which the shipped CSP rightly blocks.
const devHeaders = { ...siteHeaders()[0]?.[1] }
delete devHeaders['Content-Security-Policy']

export default defineConfig({
  plugins: [react(), cloudflareHeaders()],
  worker: { format: 'es' },
  // jSquash finds its .wasm files relative to its own modules, so it can't be pre-bundled.
  // The same goes for ffmpeg's worker. The rest is listed so the dev server doesn't reload mid-test on discovering it.
  optimizeDeps: {
    exclude: ['@jsquash/avif', '@jsquash/webp', '@ffmpeg/ffmpeg'],
    include: ['comlink', 'heic-to/csp', 'piexifjs'],
  },
  server: { headers: devHeaders },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
})
