import { expect, it } from 'vitest'
import { version } from 'pdfjs-dist/package.json'
import { PDFJS_ASSETS } from '../../src/config'

it('keeps the pdf.js files under the version that is installed', () => {
  expect(PDFJS_ASSETS).toBe(`/assets/pdfjs-${version}/`)
})
