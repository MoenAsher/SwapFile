import { expect, it } from 'vitest'
import { FFMPEG_CORE_VERSION, PDFJS_ASSETS } from '../../src/config'
import { CORE_URLS, hasEngine, isEngineAsset } from '../../src/pwa/caches'

it('keeps only the big files for later', () => {
  for (const path of [
    '/assets/heic-to-_Lb7lx0w.js',
    '/assets/avif_enc-Co4TcJko.wasm',
    '/assets/pdf.worker.min-B5Yc7dP4.mjs',
    `${PDFJS_ASSETS}cmaps/78-H.bcmap`,
  ])
    expect(isEngineAsset(path)).toBe(true)
  for (const path of ['/', '/assets/pdf.worker-BFZyJGm_.js', '/assets/avif_enc-abc.js', '/sw.js'])
    expect(isEngineAsset(path)).toBe(false)
})

it('names cores by their pinned version', () => {
  for (const url of [...CORE_URLS['ffmpeg-mt'], ...CORE_URLS['ffmpeg-st']])
    expect(url).toContain(`@${FFMPEG_CORE_VERSION}/`)
})

it('counts an engine as cached only when all of it is', () => {
  const urls = CORE_URLS['ffmpeg-mt']
  expect(hasEngine('ffmpeg-mt', urls)).toBe(true)
  expect(hasEngine('ffmpeg-mt', urls.slice(1))).toBe(false)
  expect(hasEngine('ffmpeg-st', urls)).toBe(false)
  expect(hasEngine('heic', ['https://example.com/assets/heic-to-abc.js'])).toBe(true)
  // The viewer needs its script and every font and character map.
  const data = __PDFJS_FILES__.map((file) => `https://example.com${PDFJS_ASSETS}${file}`)
  const script = 'https://example.com/assets/pdf.worker.min-abc.mjs'
  expect(data.length).toBeGreaterThan(180)
  expect(hasEngine('pdf', data)).toBe(false)
  expect(hasEngine('pdf', [script, ...data.slice(1)])).toBe(false)
  expect(hasEngine('pdf', [script, ...data])).toBe(true)
})
