import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const names = [
  'alpha.pdf',
  'beta.pdf',
  'fifty.pdf',
  'encrypted.pdf',
  'restricted.pdf',
  'photo.heic',
  'photo.jpg',
]
const files = Object.fromEntries(
  names.map((name) => [name, readFileSync(`tests/fixtures/${name}`).toString('base64')]),
)

/**
 * Makes an editor with its real worker, and helpers to look at what comes out. They live on the
 * page, where `evaluate` callbacks can reach them.
 */
async function open(page: Page) {
  // The dev server's 304 replies carry no COEP header, so WebKit refuses to start a second worker
  // from them. Routing turns the cache off. The built files are never revalidated.
  await page.route('**/*', (route) => route.continue())
  await page.goto('/')
  await page.evaluate(async (files) => {
    const editorPath = '/src/engines/pdf/editor.ts'
    const pdfjsPath = '/node_modules/.vite/deps/pdfjs-dist_legacy_build_pdf__mjs.js'
    const { createPdfEditor } = await import(/* @vite-ignore */ editorPath)
    const pdfjs = await import(/* @vite-ignore */ pdfjsPath)
    pdfjs.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'
    const file = (name: string) =>
      new File([Uint8Array.from(atob(files[name]!), (c) => c.charCodeAt(0))], name)
    async function withPage<T>(blob: Blob, read: (pdf: never) => Promise<T>) {
      const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) })
      try {
        return await read((await task.promise) as never)
      } finally {
        await task.destroy()
      }
    }
    Object.assign(window, {
      editor: createPdfEditor(),
      file,
      options: (onProgress: (p: number) => void = () => {}) => ({
        signal: new AbortController().signal,
        onProgress,
      }),
      words: (blob: Blob) =>
        withPage(blob, async (pdf: import('pdfjs-dist').PDFDocumentProxy) => {
          const pages = []
          for (let n = 1; n <= pdf.numPages; n++) {
            const { items } = await (await pdf.getPage(n)).getTextContent()
            pages.push(
              items
                .map((i) => ('str' in i ? i.str : ''))
                .join(' ')
                .replace(/\s+/g, ' ')
                .trim(),
            )
          }
          return pages
        }),
      /** The first page drawn small, and the colour near each corner of its picture. */
      look: (blob: Blob) =>
        withPage(blob, async (pdf: import('pdfjs-dist').PDFDocumentProxy) => {
          const sheet = await pdf.getPage(1)
          const viewport = sheet.getViewport({ scale: 1 })
          const canvas = document.createElement('canvas')
          canvas.width = Math.round(viewport.width)
          canvas.height = Math.round(viewport.height)
          await sheet.render({ canvas, viewport }).promise
          const context = canvas.getContext('2d')!
          // A 60x80 picture on A4 with a small margin: full width, less the margins.
          const width = canvas.width - 36
          const height = (width * 80) / 60
          const top = (canvas.height - height) / 2
          const at = (x: number, y: number) => [
            ...context.getImageData(18 + x * width, top + y * height, 1, 1).data.slice(0, 3),
          ]
          return {
            size: [canvas.width, canvas.height],
            corners: [at(0.1, 0.1), at(0.9, 0.1), at(0.1, 0.9), at(0.9, 0.9)],
          }
        }),
    })
  }, files)
}

declare const editor: import('../../src/engines/pdf/types').PdfEditor
declare const file: (name: string) => File
declare const options: (
  onProgress?: (p: number) => void,
) => import('../../src/engines/pdf/types').PdfRunOptions
declare const words: (blob: Blob) => Promise<string[]>
declare const look: (blob: Blob) => Promise<{ size: number[]; corners: number[][] }>

test.beforeEach(async ({ page }) => open(page))

test('every operation runs in the worker', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const percents: number[] = []
    const alpha = file('alpha.pdf')
    const merged = await editor.merge(
      [alpha, file('beta.pdf')],
      options((p) => percents.push(p)),
    )
    const parts = await editor.split(
      file('beta.pdf'),
      { by: 'ranges', ranges: [[1, 2]] },
      options(),
    )
    const organized = await editor.organize(
      alpha,
      [
        { page: 2, turn: 90 },
        { page: 1, turn: 0 },
      ],
      options(),
    )
    const numbered = await editor.addPageNumbers(
      alpha,
      { position: 'top-right', start: 5, fontSize: 12 },
      options(),
    )
    const marked = await editor.watermark(
      alpha,
      { text: 'DRAFT', opacity: 0.3, rotation: 45, fontSize: 48, ranges: null },
      options(),
    )
    const light = await editor.compressLight(alpha, options())
    return {
      count: await editor.pageCount(alpha),
      percents,
      merged: await words(merged.blob),
      parts: [parts[0]!.label, await words(parts[0]!.blob)],
      organized: await words(organized.blob),
      numbered: await words(numbered.blob),
      marked: await words(marked.blob),
      light: light.blob.size <= alpha.size,
    }
  })
  expect(result).toEqual({
    count: 2,
    percents: [45, 90, 100],
    merged: ['Alpha page 1', 'Alpha page 2', 'Beta page 1', 'Beta page 2', 'Beta page 3'],
    parts: ['1-2', ['Beta page 1', 'Beta page 2']],
    organized: ['Alpha page 2', 'Alpha page 1'],
    numbered: ['Alpha page 1 5', 'Alpha page 2 6'],
    marked: ['Alpha page 1 DRAFT', 'Alpha page 2 DRAFT'],
    light: true,
  })
})

for (const name of ['photo.heic', 'photo.jpg'])
  test(`${name} comes out upright on A4`, async ({ page }) => {
    const { size, corners } = await page.evaluate(async (name) => {
      const made = await editor.fromImages([file(name)], { size: 'a4', margin: 'small' }, options())
      return look(made.blob)
    }, name)
    expect(size).toEqual([595, 842])
    // Red, green, blue and white, clockwise from the top left as the photo is meant to be seen.
    const high = corners.map((rgb) => rgb.map((v) => (v > 150 ? 1 : v < 100 ? 0 : v)))
    expect(high).toEqual([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 1],
    ])
  })

test('a cancel in the middle leaves the editor working', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const controller = new AbortController()
    const cancelled = await editor
      .split(
        file('fifty.pdf'),
        { by: 'every', pages: 1 },
        { signal: controller.signal, onProgress: () => controller.abort() },
      )
      .then(
        () => 'finished',
        (error: Error) => error.name,
      )
    const parts = await editor.split(file('fifty.pdf'), { by: 'every', pages: 25 }, options())
    return { cancelled, labels: parts.map((p) => p.label) }
  })
  expect(result).toEqual({ cancelled: 'AbortError', labels: ['1-25', '26-50'] })
})

test('refuses encrypted and restricted PDFs', async ({ page }) => {
  const messages = await page.evaluate(async () => {
    const message = (job: Promise<unknown>) =>
      job.then(
        () => 'no error',
        (error: Error) => error.message,
      )
    return [
      await message(editor.pageCount(file('encrypted.pdf'))),
      await message(editor.merge([file('alpha.pdf'), file('restricted.pdf')], options())),
    ]
  })
  const refused = 'This PDF is password-protected. Unlocking is not supported.'
  expect(messages).toEqual([refused, `restricted.pdf: ${refused}`])
})
