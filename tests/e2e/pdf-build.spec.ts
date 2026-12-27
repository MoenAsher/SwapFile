import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '../support/test'

const upload = (name: string, buffer = readFileSync(`tests/fixtures/${name}`)) => ({
  name,
  mimeType: '',
  buffer,
})
type Upload = ReturnType<typeof upload>
const alpha = () => upload('alpha.pdf')
const beta = () => upload('beta.pdf')
const encrypted = () => upload('encrypted.pdf')
const LOCKED = 'This PDF is password-protected. Unlocking is not supported.'

const choose = (page: Page, ...files: Upload[]) =>
  page.locator('input[type=file]').first().setInputFiles(files)
const rows = (page: Page) => page.getByRole('list', { name: 'Files to convert' }).locator('li')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
/** Engine loading and converting take longer than the usual wait. */
const SLOW = { timeout: 60_000 }

/** Changes settings in the side panel, or in the sheet on a phone. */
async function inSettings(page: Page, change: () => Promise<unknown>) {
  await expect(rows(page).first()).toBeVisible()
  const open = button(page, 'Settings')
  const phone = await open.isVisible()
  if (phone) await open.click()
  await change()
  if (phone) await button(page, 'Done').click()
}

/** Saves a file with the button of this name and says where it is. */
async function save(page: Page, name: string, control = `Save ${name}`): Promise<string> {
  await expect(button(page, control)).toBeVisible(SLOW)
  const event = page.waitForEvent('download')
  await button(page, control).click()
  const download = await event
  expect(download.suggestedFilename()).toBe(name)
  return download.path()
}

/** Each page of a saved PDF: its size in points and the pieces of text on it. */
async function read(path: string) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 })
  const doc = await task.promise
  const pages: { size: number[]; text: string[] }[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const { width, height } = page.getViewport({ scale: 1 })
    const { items } = await page.getTextContent()
    pages.push({
      size: [Math.round(width), Math.round(height)],
      text: items.flatMap((item) => ('str' in item && item.str.trim() ? [item.str] : [])),
    })
  }
  await task.destroy()
  return pages
}
const texts = async (path: string) => (await read(path)).map((page) => page.text)

const ALPHA = [['Alpha page 1'], ['Alpha page 2']]
const BETA = [['Beta page 1'], ['Beta page 2'], ['Beta page 3']]

let problems: string[]
test.beforeEach(({ page }) => {
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
})
test.afterEach(() => expect(problems).toEqual([]))

test('merge keeps the order shown, which the keyboard and dragging can change', async ({
  page,
}) => {
  test.slow()
  await page.goto('/pdf/merge')
  await choose(page, alpha())
  await expect(page.getByText('Add at least one more PDF to merge.')).toBeVisible()
  await expect(button(page, 'Merge PDFs')).toBeDisabled()
  await choose(page, beta())
  await button(page, 'Merge 2 PDFs').click()
  expect(await texts(await save(page, 'merged.pdf'))).toEqual([...ALPHA, ...BETA])

  const up = button(page, 'Move beta.pdf up')
  await up.focus()
  await page.keyboard.press('Enter')
  await expect(up).toBeFocused()
  await expect(page.getByText('beta.pdf moved to position 1.')).toBeAttached()
  // The old result no longer fits.
  await expect(button(page, 'Save merged.pdf')).toHaveCount(0)
  await button(page, 'Merge 2 PDFs').focus()
  await page.keyboard.press('Enter')
  expect(await texts(await save(page, 'merged.pdf'))).toEqual([...BETA, ...ALPHA])

  const handle = rows(page).nth(1).locator('[data-action=drag]')
  await handle.hover()
  await page.mouse.down()
  await rows(page).nth(0).hover()
  await page.mouse.up()
  await expect(rows(page).first()).toContainText('alpha.pdf')

  await button(page, 'Remove alpha.pdf').click()
  await expect(button(page, 'Remove beta.pdf')).toBeFocused()
  await expect(rows(page)).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(rows(page)).toHaveCount(0)
  await expect(button(page, 'Choose files')).toBeFocused()
})

test('split by ranges gives a file for each, and a zip of them', async ({ page }) => {
  test.slow()
  await page.goto('/pdf/split')
  await choose(page, beta())
  await expect(page.getByText('This PDF has 3 pages.')).toBeVisible(SLOW)
  await inSettings(page, async () => {
    const pages = field(page, 'Pages')
    await pages.fill('1-2, 4')
    await expect(pages).toHaveAttribute('aria-invalid', 'true')
    await expect(pages).toHaveAccessibleDescription('This PDF has 3 pages.')
  })
  await expect(button(page, 'Split PDF')).toBeDisabled()
  await expect(page.getByText('Check the pages to split in Settings.')).toBeVisible()
  await inSettings(page, () => field(page, 'Pages').fill('1-2, 3'))
  await button(page, 'Split PDF').click()
  expect(await texts(await save(page, 'beta-1-2.pdf'))).toEqual(BETA.slice(0, 2))
  expect(await texts(await save(page, 'beta-3.pdf'))).toEqual(BETA.slice(2))

  const zip = await save(page, 'swapfile-pdf-split.zip', 'Download all (.zip)')
  const listed = spawnSync('unzip', ['-Z1', zip], { encoding: 'utf8' })
  expect(listed.stdout.trim().split('\n')).toEqual(['beta-1-2.pdf', 'beta-3.pdf'])

  // Changing a setting drops the result.
  await inSettings(page, () => radio(page, 'Every page').check())
  await expect(button(page, 'Save beta-3.pdf')).toHaveCount(0)
  await button(page, 'Split PDF').click()
  await expect(button(page, 'Save beta-2.pdf')).toBeVisible(SLOW)
})

test('pictures become one PDF, an A4 page each', async ({ page }) => {
  test.slow()
  await page.goto('/pdf/from-images')
  await choose(page, upload('photo.heic'), upload('transparent.png'))
  await button(page, 'Make PDF').click()
  const pages = await read(await save(page, 'photo.pdf'))
  expect(pages).toHaveLength(2)
  for (const { size } of pages) expect([...size].sort((a, b) => a - b)).toEqual([595, 842])
})

test('page numbers land on every page of every file', async ({ page }) => {
  test.slow()
  await page.goto('/pdf/number')
  await choose(page, alpha(), beta())
  await inSettings(page, () => field(page, 'First number').fill('seven'))
  const why = page.getByText('Check the first number in Settings.')
  await button(page, 'Convert 2 files').click()
  await expect(why).toBeFocused()
  await expect(button(page, 'Save alpha-numbered.pdf')).toHaveCount(0)
  await inSettings(page, async () => {
    await field(page, 'First number').fill('7')
    await radio(page, 'Top right').check()
  })
  await button(page, 'Convert 2 files').click()
  expect(await texts(await save(page, 'alpha-numbered.pdf'))).toEqual(
    ALPHA.map(([label], i) => [label, `${7 + i}`]),
  )
  expect(await texts(await save(page, 'beta-numbered.pdf'))).toEqual(
    BETA.map(([label], i) => [label, `${7 + i}`]),
  )
})

test('a watermark lands on the pages asked for and no others', async ({ page }) => {
  test.slow()
  await page.goto('/pdf/watermark')
  await choose(page, alpha(), beta())
  const empty = page.getByText('Type the watermark text in Settings.')
  await button(page, 'Convert 2 files').click()
  await expect(empty).toBeFocused()
  await inSettings(page, () => field(page, 'Text').fill('Draft ☃'))
  await expect(page.getByText(/can't be used in a watermark: ☃/).first()).toBeVisible()
  await button(page, 'Convert 2 files').click()
  await expect(button(page, 'Save alpha-watermarked.pdf')).toHaveCount(0)

  await inSettings(page, async () => {
    await field(page, 'Text').fill('Draft')
    await radio(page, 'A range of pages').check()
    await field(page, 'Page range').fill('2-9')
  })
  await button(page, 'Convert 2 files').click()
  const marked = (pages: string[][]) => pages.map((text, i) => (i ? [...text, 'Draft'] : text))
  expect(await texts(await save(page, 'alpha-watermarked.pdf'))).toEqual(marked(ALPHA))
  expect(await texts(await save(page, 'beta-watermarked.pdf'))).toEqual(marked(BETA))
})

test('a protected PDF is explained in merge and split', async ({ page }) => {
  test.slow()
  await page.goto('/pdf/merge')
  await choose(page, alpha(), encrypted())
  await button(page, 'Merge 2 PDFs').click()
  await expect(page.getByRole('alert')).toContainText(`encrypted.pdf: ${LOCKED}`, SLOW)

  await page.goto('/pdf/split')
  await choose(page, encrypted())
  await expect(page.getByRole('alert')).toContainText(`encrypted.pdf: ${LOCKED}`, SLOW)
  await expect(button(page, 'Split PDF')).toBeDisabled()
})

test('a protected PDF fails alone among page numbers and watermarks', async ({ page }) => {
  test.slow()
  for (const [route, out] of [
    ['/pdf/number', 'alpha-numbered.pdf'],
    ['/pdf/watermark', 'alpha-watermarked.pdf'],
  ] as const) {
    await page.goto(route)
    await choose(page, encrypted(), alpha())
    if (route === '/pdf/watermark') await inSettings(page, () => field(page, 'Text').fill('Draft'))
    await button(page, 'Convert 2 files').click()
    await expect(button(page, `Save ${out}`)).toBeVisible(SLOW)
    await expect(rows(page).filter({ hasText: 'encrypted.pdf' })).toContainText(LOCKED)
  }
})

/** Keeps what is sent to workers until `release`, so that a merge stays under way. */
const holdableWorkers = (page: Page) =>
  page.addInitScript(() => {
    const post = Worker.prototype.postMessage
    let held: (() => void)[] | undefined
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      const send = () => Reflect.apply(post, this, args)
      if (held) held.push(send)
      else send()
    }
    Object.assign(window, {
      hold: () => (held = []),
      release: () => {
        const waiting = held ?? []
        held = undefined
        waiting.forEach((send) => send())
      },
    })
  })
const workers = (page: Page, what: 'hold' | 'release') =>
  page.evaluate((name) => (window as unknown as Record<string, () => void>)[name]!(), what)

test('a merge outlives the page, and can be cancelled and started again', async ({ page }) => {
  test.slow()
  await holdableWorkers(page)
  await page.goto('/pdf')
  await page.goto('/pdf/merge')
  await choose(page, alpha(), beta())
  await workers(page, 'hold')
  await button(page, 'Merge 2 PDFs').click()
  await expect(button(page, 'Cancel')).toBeVisible()
  await page.getByRole('banner').getByRole('link', { name: 'Swapfile' }).click()
  await expect(page.getByRole('heading', { name: 'Pick a category' })).toBeVisible()
  await workers(page, 'release')
  await page.goBack()
  await expect(button(page, 'Save merged.pdf')).toBeVisible(SLOW)

  await button(page, 'Move beta.pdf up').click()
  await workers(page, 'hold')
  await button(page, 'Merge 2 PDFs').click()
  await button(page, 'Cancel').click()
  await expect(button(page, 'Merge 2 PDFs')).toBeEnabled()
  await workers(page, 'release')
  await expect(button(page, 'Save merged.pdf')).toHaveCount(0)
  await button(page, 'Merge 2 PDFs').click()
  expect(await texts(await save(page, 'merged.pdf'))).toEqual([...BETA, ...ALPHA])
})

/** Axe finds nothing, nothing scrolls sideways and everything to press is 48px. */
async function sound(page: Page, where: string) {
  const before = page.viewportSize()!
  for (const width of [320, 360, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const report = () =>
      page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        small: [
          ...document.querySelectorAll(
            'button, summary, header a, footer a, input[type=text], input[type=range], label:has(input[type=radio])',
          ),
        ]
          .map((el) => ({ box: el.getBoundingClientRect(), html: el.outerHTML.slice(0, 80) }))
          .filter(({ box }) => box.width > 0 && (box.height < 47.5 || box.width < 47.5))
          .map(({ html }) => html),
      }))
    // Polled: the page lays itself out again a moment after it is resized.
    await expect
      .poll(report, { message: `${where} at ${width}` })
      .toEqual({ overflow: 0, small: [] })
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.map((v) => `${where} at ${width}: ${v.id} ${v.nodes[0]?.html}`)).toEqual([])
    // The settings, which a narrow screen keeps in a sheet.
    const open = button(page, 'Settings')
    if (await open.isVisible()) {
      await open.click()
      await expect
        .poll(report, { message: `${where} settings at ${width}` })
        .toEqual({ overflow: 0, small: [] })
      const sheet = await new AxeBuilder({ page }).analyze()
      expect(sheet.violations.map((v) => `${where} settings: ${v.id}`)).toEqual([])
      await button(page, 'Done').click()
    }
  }
  await page.setViewportSize(before)
  // A moment later the side panel of the last size gives way to the button.
  if (before.width < 1024) await expect(page.locator('aside')).toHaveCount(0)
}

const long = () => upload(`${'a-very-long-file-name-'.repeat(5)}.pdf`, alpha().buffer)

test('merge is sound at every width', async ({ page }) => {
  test.slow()
  await page.goto('/pdf/merge')
  await choose(page, long(), encrypted())
  await button(page, 'Merge 2 PDFs').click()
  await expect(page.getByRole('alert')).toBeVisible(SLOW)
  await button(page, 'Details').click()
  await sound(page, 'merge error')
  await button(page, 'Remove encrypted.pdf').click()
  await choose(page, beta())
  await button(page, 'Merge 2 PDFs').click()
  await expect(button(page, 'Save merged.pdf')).toBeVisible(SLOW)
  await sound(page, 'merge result')
})

test('split is sound at every width', async ({ page }) => {
  test.slow()
  await page.goto('/pdf/split')
  await choose(page, long())
  await expect(page.getByText('This PDF has 2 pages.')).toBeVisible(SLOW)
  await inSettings(page, () => field(page, 'Pages').fill('9'))
  await sound(page, 'split error')
  await inSettings(page, () => field(page, 'Pages').fill('1, 2'))
  await button(page, 'Split PDF').click()
  await expect(button(page, 'Download all (.zip)')).toBeVisible(SLOW)
  await sound(page, 'split result')
})

test('images to PDF is sound at every width', async ({ page }) => {
  test.slow()
  await page.goto('/pdf/from-images')
  await choose(page, upload('broken.png', Buffer.from('\x89PNG\r\n\x1a\nnot a picture')))
  await button(page, 'Make PDF').click()
  await expect(page.getByRole('alert')).toContainText('broken.png', SLOW)
  await sound(page, 'images error')
  await button(page, 'Remove broken.png').click()
  await choose(page, upload('photo.jpg'), upload('transparent.png'))
  await button(page, 'Make PDF').click()
  await expect(button(page, 'Save photo.pdf')).toBeVisible(SLOW)
  await sound(page, 'images result')
})

for (const [route, label] of [
  ['/pdf/number', 'page numbers'],
  ['/pdf/watermark', 'watermark'],
] as const) {
  test(`${label} is sound at every width`, async ({ page }) => {
    test.slow()
    await page.goto(route)
    await choose(page, long(), encrypted())
    if (label === 'watermark') {
      await sound(page, `${label} without text`)
      await inSettings(page, async () => {
        await field(page, 'Text').fill('Draft')
        await radio(page, 'A range of pages').check()
      })
      await inSettings(page, () => field(page, 'Page range').fill('1'))
    }
    await button(page, 'Convert 2 files').click()
    await expect(rows(page).filter({ hasText: 'encrypted.pdf' })).toContainText(LOCKED, SLOW)
    await expect(button(page, 'Convert again')).toBeVisible(SLOW)
    await sound(page, label)
  })
}
