import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { PDFJS_ASSETS } from './src/config'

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

/** What pdf.js fetches as it needs it: character maps, stand-in fonts and image decoders. */
const PDFJS_FILES = [
  ['cmaps', /./],
  ['standard_fonts', /./],
  ['iccs', /./],
  ['wasm', /^(LICENSE_(?!.*QUICKJS)|(jbig2|openjpeg|qcms_bg)\.wasm$)/],
] as const

/** Serves them from our own origin, under /assets so that they get its long cache time. */
function pdfjsAssets(): Plugin {
  const root = 'node_modules/pdfjs-dist'
  const files = PDFJS_FILES.flatMap(([dir, wanted]) =>
    readdirSync(join(root, dir))
      .filter((name) => wanted.test(name))
      .map((name) => `${dir}/${name}`),
  )
  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        const file = files.find((f) => path === PDFJS_ASSETS + f)
        if (!file) return next()
        for (const [name, value] of Object.entries(devHeaders)) res.setHeader(name, value)
        if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
        res.end(readFileSync(join(root, file)))
      })
    },
    generateBundle() {
      for (const file of files)
        this.emitFile({
          type: 'asset',
          fileName: (PDFJS_ASSETS + file).slice(1),
          source: readFileSync(join(root, file)),
        })
    },
  }
}

// The dev server injects inline scripts, which the shipped CSP rightly blocks.
const devHeaders = { ...siteHeaders()[0]?.[1] }
delete devHeaders['Content-Security-Policy']

export default defineConfig({
  plugins: [react(), cloudflareHeaders(), pdfjsAssets()],
  worker: { format: 'es' },
  // jSquash finds its .wasm files relative to its own modules, so it can't be pre-bundled.
  // The same goes for ffmpeg's worker. The rest is listed so the dev server doesn't reload mid-test on discovering it.
  optimizeDeps: {
    exclude: ['@jsquash/avif', '@jsquash/webp', '@ffmpeg/ffmpeg'],
    include: ['comlink', 'heic-to/csp', 'piexifjs', 'pdf-lib', 'pdfjs-dist/legacy/build/pdf.mjs'],
  },
  server: { headers: devHeaders },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
})
