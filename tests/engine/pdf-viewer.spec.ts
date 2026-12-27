import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '../support/test'
import { ALREADY_SMALL, ENCRYPTED, TEXT_LOST } from '../../src/engines/pdf/types'
import { UNREADABLE } from '../../src/lib/errors'

const read = (name: string) => readFileSync(`tests/fixtures/${name}`)
const base64 = (name: string) => read(name).toString('base64')

/** Puts the real viewer and a way to read fixtures on `window`. */
async function start(page: Page) {
  await page.goto('/')
  await page.evaluate(async () => {
    const path = '/src/engines/pdf/viewer.ts'
    const { createPdfViewer } = await import(/* @vite-ignore */ path)
    Object.assign(window, {
      viewer: createPdfViewer(),
      pdf: (data: string) =>
        new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'a.pdf'),
    })
  })
}

interface Harness {
  viewer: import('../../src/engines/pdf/types').PdfViewer
  pdf(data: string): File
}

/** Page sizes of toImages, and how many dark pixels each has. */
const toImages = (page: Page, name: string, scale: 1 | 2) =>
  page.evaluate(
    async ({ data, scale }) => {
      const { viewer, pdf } = window as unknown as Harness
      const images = await viewer.toImages(
        pdf(data),
        { format: 'png', scale },
        { signal: new AbortController().signal, onProgress: () => {} },
      )
      return Promise.all(
        images.map(async ({ blob }) => {
          const bitmap = await createImageBitmap(blob)
          const canvas = document.createElement('canvas')
          canvas.width = bitmap.width
          canvas.height = bitmap.height
          const context = canvas.getContext('2d')!
          context.drawImage(bitmap, 0, 0)
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
          let dark = 0
          // Black text only: the fixtures' blue box has more blue than this.
          for (let i = 0; i < data.length; i += 4) {
            if (data[i]! < 80 && data[i + 1]! < 80 && data[i + 2]! < 80) dark++
          }
          return { type: blob.type, size: [bitmap.width, bitmap.height], dark, corner: data[0] }
        }),
      )
    },
    { data: base64(name), scale },
  )

test('PDF to PNG has the exact size, a white background and the text', async ({ page }) => {
  await start(page)
  const images = await toImages(page, 'alpha.pdf', 2)
  expect(images).toHaveLength(2)
  for (const image of images) {
    expect(image.type).toBe('image/png')
    expect(image.size).toEqual([1191, 1684])
    expect(image.corner).toBe(255)
    // Helvetica isn't embedded, so this is drawn with a stand-in font.
    expect(image.dark).toBeGreaterThan(1000)
  }
})

test('turned and cropped pages come out as seen', async ({ page }) => {
  await start(page)
  const images = await toImages(page, 'awkward.pdf', 1)
  expect(images.map((i) => i.size)).toEqual([
    [842, 595],
    [400, 400],
    [842, 595],
  ])
})

test('Chinese text is drawn, and everything it needs is fetched', async ({ page, context }) => {
  const fetched: string[] = []
  const failed: string[] = []
  context.on('response', (response) => {
    if (response.url().includes('/assets/pdfjs-')) fetched.push(response.url())
    if (response.status() >= 400) failed.push(response.url())
  })
  context.on('requestfailed', (request) => failed.push(request.url()))
  await start(page)
  const [image] = await toImages(page, 'chinese.pdf', 1)
  expect(image!.dark).toBeGreaterThan(200)
  expect(failed).toEqual([])
  expect(fetched.some((url) => url.includes('/cmaps/'))).toBe(true)
})

test('a thumbnail has the longest side asked for', async ({ page }) => {
  await start(page)
  const result = await page.evaluate(async (data) => {
    const { viewer, pdf } = window as unknown as Harness
    const view = await viewer.open(pdf(data))
    const canvas = document.createElement('canvas')
    await view.renderThumb(1, canvas, 200)
    const size = await view.pageSize(1)
    view.close()
    return { pages: view.pageCount, canvas: [canvas.width, canvas.height], size }
  }, base64('alpha.pdf'))
  expect(result.pages).toBe(2)
  expect(result.canvas).toEqual([141, 200])
  expect(result.size.width).toBeCloseTo(595.28)
  expect(result.size.height).toBeCloseTo(841.89)
})

const strong = (page: Page, name: string) =>
  page.evaluate(async (data) => {
    const { viewer, pdf } = window as unknown as Harness
    const input = pdf(data)
    const { blob, note } = await viewer.compressStrong(
      input,
      { dpi: 96 },
      { signal: new AbortController().signal, onProgress: () => {} },
    )
    const view = await viewer.open(new File([blob], 'b.pdf'))
    const { width, height } = await view.pageSize(1)
    view.close()
    return { note, size: blob.size, same: blob === input, pages: view.pageCount, width, height }
  }, base64(name))

test('strong compression shrinks a scan and returns a small PDF unchanged', async ({ page }) => {
  await start(page)
  const scan = await strong(page, 'scan.pdf')
  expect(scan.note).toBe(TEXT_LOST)
  expect(scan.size).toBeLessThan(read('scan.pdf').length / 2)
  expect(scan.pages).toBe(2)
  expect(scan.width).toBeCloseTo(595.28)
  expect(scan.height).toBeCloseTo(841.89)

  const alpha = await strong(page, 'alpha.pdf')
  expect(alpha).toMatchObject({ note: ALREADY_SMALL, same: true })
})

test('protected and damaged files are refused', async ({ page }) => {
  await start(page)
  const inputs = [base64('encrypted.pdf'), base64('restricted.pdf'), btoa('%PDF-1.7 nonsense')]
  const messages = await page.evaluate(async (inputs) => {
    const { viewer, pdf } = window as unknown as Harness
    const messages: string[] = []
    for (const data of inputs) {
      await viewer.open(pdf(data)).then(
        () => messages.push('opened'),
        (error: Error) => messages.push(error.message),
      )
    }
    return messages
  }, inputs)
  expect(messages).toEqual([ENCRYPTED, ENCRYPTED, UNREADABLE])
})

test('a cancelled run leaves the viewer working', async ({ page }) => {
  await start(page)
  const result = await page.evaluate(async (data) => {
    const { viewer, pdf } = window as unknown as Harness
    const stop = new AbortController()
    const settings = { format: 'jpg', scale: 1 } as const
    const cancelled = await viewer
      .toImages(pdf(data), settings, { signal: stop.signal, onProgress: () => stop.abort() })
      .then(
        () => 'finished',
        (error: Error) => error.name,
      )
    const again = await viewer.toImages(pdf(data), settings, {
      signal: new AbortController().signal,
      onProgress: () => {},
    })
    return { cancelled, pages: again.length }
  }, base64('fifty.pdf'))
  expect(result).toEqual({ cancelled: 'AbortError', pages: 50 })
})

/** Mounts a PageGrid holding all of fifty.pdf, on an otherwise empty page. */
async function mountGrid(page: Page) {
  await page.setViewportSize({ width: 360, height: 780 })
  await start(page)
  await page.evaluate(async (data) => {
    const load = (path: string) => import(/* @vite-ignore */ path)
    // The same copies of React that the app's own modules get.
    const main = await (await fetch('/src/main.tsx')).text()
    const dep = (name: string) => new RegExp(`"(/node_modules/\\.vite/deps/${name}\\.js[^"]*)"`)
    const { default: React } = await load(dep('react').exec(main)![1]!)
    const { default: ReactDOM } = await load(dep('react-dom_client').exec(main)![1]!)
    const { PageGrid } = await load('/src/components/PageGrid.tsx')
    const { viewer, pdf } = window as unknown as Harness
    const view = await viewer.open(pdf(data))
    const first = Array.from({ length: view.pageCount }, (_, i) => ({
      id: `p${i + 1}`,
      page: i + 1,
      turn: 0,
    }))
    function Harnessed() {
      const [pages, setPages] = React.useState(first)
      Object.assign(window, { pages })
      return React.createElement(PageGrid, { view, pages, onChange: setPages })
    }
    document.body.innerHTML = '<main style="padding: 1rem"><h1>Pages</h1><div></div></main>'
    ReactDOM.createRoot(document.querySelector('main div')).render(React.createElement(Harnessed))
  }, base64('fifty.pdf'))
  await expect(page.getByRole('listitem')).toHaveCount(50)
}

/** The pages whose picture is on a canvas now. */
const drawn = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-sheet]')]
      .filter((sheet) => (sheet.querySelector('canvas')?.width ?? 0) > 0)
      .map((sheet) => Number(sheet.dataset.sheet)),
  )

const order = (page: Page, count: number) =>
  page.evaluate(
    (count) =>
      (window as unknown as { pages: { page: number; turn: number }[] }).pages
        .slice(0, count)
        .map((p) => p.page),
    count,
  )

test('only the pages near the screen are drawn', async ({ page }) => {
  await mountGrid(page)
  await expect.poll(() => drawn(page)).toContain(1)
  const top = await drawn(page)
  expect(top.length).toBeLessThan(20)
  expect(top).not.toContain(50)

  await page.getByText('Page 50', { exact: true }).scrollIntoViewIfNeeded()
  await expect.poll(() => drawn(page)).toContain(50)
  await expect.poll(() => drawn(page)).not.toContain(1)
  expect(await page.locator('canvas').count()).toBeLessThan(20)
})

test('pages can be reordered by keyboard alone, turned and deleted', async ({ page }) => {
  await mountGrid(page)
  const down = page.getByRole('button', { name: 'Move page 1 down' })
  await down.focus()
  await page.keyboard.press('Enter')
  await expect(down).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(down).toBeFocused()
  expect(await order(page, 3)).toEqual([2, 3, 1])
  await expect(page.getByText('Page 1 moved to position 3.')).toBeAttached()

  // At the end of the list the button does nothing and keeps the focus.
  const up = page.getByRole('button', { name: 'Move page 2 up' })
  await up.focus()
  await page.keyboard.press('Enter')
  await expect(up).toBeFocused()
  expect(await order(page, 3)).toEqual([2, 3, 1])

  await expect.poll(() => drawn(page)).toContain(2)
  await page.evaluate(() => {
    document.querySelector('[data-sheet="2"] canvas')!.setAttribute('data-first', '')
  })
  await page.getByRole('button', { name: 'Turn page 2', exact: true }).press('Enter')
  const sheet = page.locator('[data-sheet="2"]')
  await expect(sheet).toHaveAttribute('style', /rotate\(90deg\)/)
  // Turned, not drawn again.
  await expect(sheet.locator('canvas[data-first]')).toHaveCount(1)

  // The press at the start of the list moved nothing, so it must not pull the focus back later.
  await up.press('Enter')
  const far = page.getByRole('button', { name: 'Turn page 15', exact: true })
  await far.press('Enter')
  await expect(page.locator('[data-sheet="15"]')).toHaveAttribute('style', /rotate\(90deg\)/)
  await expect(far).toBeFocused()

  await page.getByRole('button', { name: 'Delete page 2', exact: true }).press('Enter')
  await expect(page.getByRole('listitem')).toHaveCount(49)
  await expect(page.getByRole('button', { name: 'Delete page 3', exact: true })).toBeFocused()
})

test('a selection is turned and deleted together, but never every page', async ({ page }) => {
  await mountGrid(page)
  await page.getByRole('checkbox', { name: 'Page 1', exact: true }).check()
  await page.getByRole('checkbox', { name: 'Page 2', exact: true }).check()
  await expect(page.getByText('2 of 50 selected')).toBeVisible()
  await page.getByRole('button', { name: 'Turn selected' }).click()
  await expect(page.locator('[data-sheet="2"]')).toHaveAttribute('style', /rotate\(90deg\)/)
  await page.getByRole('button', { name: 'Delete selected' }).click()
  await expect(page.getByText('0 of 48 selected')).toBeVisible()

  await page.getByRole('button', { name: 'Select all' }).click()
  await expect(page.getByText('48 of 48 selected')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete selected' })).toBeDisabled()
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(page.getByText('0 of 48 selected')).toBeVisible()
})

test('the focus stays in the grid when a button disables or removes itself', async ({ page }) => {
  await mountGrid(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })

  await button('Select all').press('Enter')
  await expect(button('Select all')).toBeFocused()
  await button('Turn selected').press('Enter')
  await expect(button('Turn selected')).toBeFocused()
  await button('Clear').press('Enter')
  await expect(page.getByText('0 of 50 selected')).toBeVisible()
  await expect(button('Select all')).toBeFocused()
})

test('nothing around a page’s buttons clips their focus ring', async ({ page }) => {
  await mountGrid(page)
  const clipping = await page
    .getByRole('button', { name: 'Turn page 1', exact: true })
    .evaluate((el) => {
      const found = []
      for (let at = el.parentElement; at && at !== document.body; at = at.parentElement) {
        const { contentVisibility, contain, overflow } = getComputedStyle(at)
        if (contentVisibility !== 'visible' || contain !== 'none' || overflow !== 'visible')
          found.push(at.className)
      }
      return found
    })
  expect(clipping).toEqual([])
})

test('deleting down to one page leaves the focus on it', async ({ page }) => {
  await mountGrid(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })

  // All but the first two.
  await button('Select all').press('Enter')
  for (const n of [1, 2]) {
    await page.getByRole('checkbox', { name: `Page ${n}`, exact: true }).uncheck()
  }
  await button('Delete selected').press('Enter')
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await expect(button('Select all')).toBeFocused()

  // Arriving at either end.
  await button('Move page 1 down').press('Enter')
  await expect(button('Move page 1 down')).toBeFocused()
  await button('Move page 1 up').press('Enter')
  await expect(button('Move page 1 up')).toBeFocused()

  // The last page can't be deleted, so its delete button can't take the focus.
  await button('Delete page 1').press('Enter')
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await expect(button('Turn page 2')).toBeFocused()
})

test('a page can be dragged by its handle', async ({ page }) => {
  await mountGrid(page)
  const handle = page.locator('[data-reorder="p1"] [data-action="drag"]')
  await handle.scrollIntoViewIfNeeded()
  const from = (await handle.boundingBox())!
  const to = (await page.locator('[data-reorder="p2"]').boundingBox())!
  await page.mouse.move(from.x + 24, from.y + 24)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => order(page, 2)).toEqual([2, 1])
  await expect(page.getByText('Page 1 moved to position 2.')).toBeAttached()
})

test('the grid fits 320px and axe finds nothing', async ({ page }) => {
  await mountGrid(page)
  await page.getByRole('checkbox', { name: 'Page 2', exact: true }).check()
  await expect.poll(() => drawn(page)).toContain(1)
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 780 })
    // Chromium lays out the skipped thumbnails off screen one frame after the rest.
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth)
    await expect.poll(wide).toBeLessThanOrEqual(width)
    const small = await page.evaluate(
      () =>
        [...document.querySelectorAll('button, [data-action]')].filter((el) => {
          const { width, height } = el.getBoundingClientRect()
          return width < 48 || height < 48
        }).length,
    )
    expect(small).toBe(0)
  }
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations).toEqual([])
})
