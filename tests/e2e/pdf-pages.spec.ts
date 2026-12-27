import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '../support/test'
import { ALREADY_SMALL, ENCRYPTED, TEXT_LOST } from '../../src/engines/pdf/types'
import { PDFJS_ASSETS } from '../../src/config'

const pdf = (name: string) => ({
  name: `${name}.pdf`,
  mimeType: '',
  buffer: readFileSync(`tests/fixtures/${name}.pdf`),
})
const choose = (page: Page, ...names: string[]) =>
  page
    .locator('input[type=file]')
    .first()
    .setInputFiles(names.map((name) => pdf(name)))
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const rows = (page: Page) => page.getByRole('list', { name: 'Files to convert' }).locator('li')
const pages = (page: Page) => page.getByRole('list', { name: 'Pages' }).getByRole('listitem')
const drawn = (page: Page) => page.locator('[data-sheet] canvas')
/** Loading the engines takes longer than the usual wait. */
const SLOW = { timeout: 60_000 }

/** A tap on a touch screen, a click elsewhere. */
async function press(page: Page, name: string, hasTouch: boolean) {
  if (hasTouch) await button(page, name).tap()
  else await button(page, name).click()
}

/** Changes settings in the side panel, or in the sheet on a phone. */
async function inSettings(page: Page, change: () => Promise<unknown>) {
  await expect(rows(page).first()).toBeVisible()
  const open = button(page, 'Settings')
  const phone = await open.isVisible()
  if (phone) await open.click()
  await change()
  if (phone) await button(page, 'Done').click()
}
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })

async function save(page: Page, name: string): Promise<string> {
  const event = page.waitForEvent('download')
  await button(page, `Save ${name}`).click()
  const download = await event
  expect(download.suggestedFilename()).toBe(name)
  return download.path()
}

/** Each page's text and turn, read by pdf.js in Node. */
async function read(path: string) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(readFileSync(path)), useSystemFonts: false })
  const doc = await task.promise
  const out: [text: string, turn: number][] = []
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number)
    const { items } = await page.getTextContent()
    out.push([items.map((item) => ('str' in item ? item.str : '')).join(''), page.rotate])
  }
  await task.destroy()
  return out
}

/** Drags one page's handle onto another's. */
async function drag(page: Page, from: number, to: number) {
  await pages(page)
    .nth(Math.min(from, to))
    .evaluate((el) => el.scrollIntoView())
  const centre = async (index: number) => {
    const box = (await pages(page).nth(index).locator('[data-action=drag]').boundingBox())!
    return [box.x + box.width / 2, box.y + box.height / 2] as const
  }
  await page.mouse.move(...(await centre(from)))
  await page.mouse.down()
  await page.mouse.move(...(await centre(to)), { steps: 8 })
  await page.mouse.up()
}

/** Presses Tab until the button has the focus. Safari reaches buttons with Alt held. */
async function tabTo(page: Page, name: string, webkit: boolean) {
  const target = button(page, name)
  await expect(target).toBeVisible()
  for (let n = 0; n < 80; n++) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press(webkit ? 'Alt+Tab' : 'Tab')
  }
  throw new Error(`The keyboard never reached "${name}".`)
}

let problems: string[]
test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
})
test.afterEach(() => expect(problems).toEqual([]))

test('pages are moved, turned and deleted by touch or mouse', async ({ page, hasTouch }) => {
  await page.goto('/pdf/organize')
  await choose(page, 'beta')
  await expect(pages(page)).toHaveCount(3, SLOW)
  const start = button(page, 'Organize PDF')
  await expect(start).toBeDisabled()
  await expect(button(page, 'Put pages back')).toBeDisabled()

  await drag(page, 1, 0)
  await expect(pages(page)).toContainText(['Page 2', 'Page 1', 'Page 3'])
  await press(page, 'Turn page 1', hasTouch)
  await press(page, 'Delete page 3', hasTouch)
  await expect(pages(page)).toContainText(['Page 2', 'Page 1'])
  await start.click()
  expect(await read(await save(page, 'beta-organized.pdf'))).toEqual([
    ['Beta page 2', 0],
    ['Beta page 1', 90],
  ])

  // A change makes the result out of date.
  await press(page, 'Turn page 2', hasTouch)
  await expect(button(page, 'Save beta-organized.pdf')).toHaveCount(0)
  await press(page, 'Put pages back', hasTouch)
  await expect(pages(page)).toContainText(['Page 1', 'Page 2', 'Page 3'])
  await expect(start).toBeDisabled()
})

test('pages are moved, turned and deleted by keyboard alone', async ({ page, browserName }) => {
  test.slow()
  const webkit = browserName === 'webkit'
  const hit = async (name: string) => {
    await tabTo(page, name, webkit)
    await page.keyboard.press('Enter')
  }
  await page.goto('/pdf/organize')
  await tabTo(page, 'Choose files', webkit)
  const picker = page.waitForEvent('filechooser')
  await page.keyboard.press('Enter')
  await (await picker).setFiles(pdf('beta'))
  await expect(pages(page)).toHaveCount(3, SLOW)

  await hit('Move page 1 down')
  await expect(pages(page)).toContainText(['Page 2', 'Page 1', 'Page 3'])
  await hit('Turn page 3')
  await page.keyboard.press('Enter')
  await hit('Delete page 2')
  await expect(pages(page)).toContainText(['Page 1', 'Page 3'])
  await hit('Organize PDF')
  await expect(button(page, 'Save beta-organized.pdf')).toBeVisible(SLOW)
  const event = page.waitForEvent('download')
  await hit('Save beta-organized.pdf')
  expect(await read(await (await event).path())).toEqual([
    ['Beta page 1', 0],
    ['Beta page 3', 180],
  ])
})

test('each page of a PDF becomes a picture, together in a zip', async ({ page }) => {
  await page.goto('/pdf/to-images')
  await choose(page, 'alpha')
  await inSettings(page, async () => {
    await radio(page, 'PNG').check()
    await expect(radio(page, '2x')).toBeChecked()
  })
  await button(page, 'Convert 1 file').click()
  await expect(button(page, 'Save alpha-images.zip')).toBeVisible(SLOW)
  const zip = await save(page, 'alpha-images.zip')
  const dir = mkdtempSync(join(tmpdir(), 'pictures-'))
  try {
    execFileSync('unzip', ['-q', zip, '-d', dir])
    expect(readdirSync(dir).sort()).toEqual(['alpha-01.png', 'alpha-02.png'])
    for (const name of readdirSync(dir)) {
      const png = readFileSync(join(dir, name))
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1191, 1684])
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('Light never grows a PDF, and Strong shrinks a scan', async ({ page }) => {
  test.slow()
  const names = ['alpha', 'awkward', 'beta', 'chinese', 'fifty', 'form', 'scan']
  await page.goto('/pdf/compress')
  await choose(page, ...names)
  await button(page, `Convert ${names.length} files`).click()
  await expect(page.getByRole('button', { name: /^Save / })).toHaveCount(names.length, SLOW)
  await expect(rows(page).filter({ hasText: 'alpha.pdf' })).toContainText(ALREADY_SMALL)
  for (const name of names) {
    const row = rows(page).filter({ hasText: `${name}.pdf` })
    const note = await row.innerText()
    const saved = note.includes(ALREADY_SMALL) ? `${name}.pdf` : `${name}-compressed.pdf`
    if (saved !== `${name}.pdf`) expect(note).toContain('smaller.')
    expect(statSync(await save(page, saved)).size).toBeLessThanOrEqual(pdf(name).buffer.length)
  }

  await button(page, 'Clear list').click()
  await choose(page, 'scan')
  await inSettings(page, async () => {
    await radio(page, 'Strong').check()
    await expect(radio(page, '150 dpi')).toBeChecked()
  })
  await expect(page.getByText(`Strong: ${TEXT_LOST}.`)).toBeVisible()
  await button(page, 'Convert 1 file').click()
  await expect(button(page, 'Save scan-compressed.pdf')).toBeVisible(SLOW)
  await expect(rows(page)).toContainText(/\d+% smaller\. Text is no longer selectable\./)
  const size = statSync(await save(page, 'scan-compressed.pdf')).size
  expect(size).toBeLessThan(pdf('scan').buffer.length)
})

test('removing a file by keyboard moves on to the next one', async ({ page }) => {
  await page.goto('/pdf/compress')
  await choose(page, 'alpha', 'beta', 'form')
  await button(page, 'Remove beta.pdf').press('Enter')
  await expect(button(page, 'Remove form.pdf')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(button(page, 'Remove alpha.pdf')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(rows(page)).toHaveCount(0)
  await expect(button(page, 'Choose files')).toBeFocused()
})

test('pages that are put back are not selected', async ({ page }) => {
  await page.goto('/pdf/organize')
  await choose(page, 'beta')
  await expect(pages(page)).toHaveCount(3, SLOW)
  await page.getByRole('checkbox', { name: 'Page 2' }).check()
  await button(page, 'Delete selected').click()
  await expect(pages(page)).toHaveCount(2)
  await button(page, 'Put pages back').click()
  await expect(pages(page)).toHaveCount(3)
  await expect(page.getByText('0 of 3 selected')).toBeVisible()
})

test('protected PDFs are refused by all three tools', async ({ page }) => {
  for (const name of ['encrypted', 'restricted']) {
    await page.goto('/pdf/organize')
    await choose(page, name)
    await expect(page.getByRole('alert')).toHaveText(ENCRYPTED, SLOW)
    await expect(button(page, 'Organize PDF')).toBeDisabled()
  }
  for (const tool of ['to-images', 'compress']) {
    await page.goto(`/pdf/${tool}`)
    await choose(page, 'encrypted', 'restricted')
    await button(page, 'Convert 2 files').click()
    await expect(rows(page).filter({ hasText: ENCRYPTED })).toHaveCount(2, SLOW)
  }
})

test('50 pages stay responsive on a narrow phone', async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/pdf/organize')
  await choose(page, 'fifty')
  await expect(pages(page)).toHaveCount(50, SLOW)

  /** Milliseconds from a tap on a page's tick box to the screen showing it. */
  const answer = (index: number) =>
    pages(page)
      .nth(index)
      .evaluate(async (item) => {
        // Brings new pages on screen, then taps while their pictures are being drawn.
        item.scrollIntoView()
        await new Promise((resolve) => requestAnimationFrame(resolve))
        await new Promise((resolve) => setTimeout(resolve, 30))
        const box = item.querySelector('input')!
        const from = performance.now()
        box.click()
        await new Promise((resolve) => requestAnimationFrame(resolve))
        await new Promise((resolve) => setTimeout(resolve))
        return performance.now() - from
      })
  const times: number[] = []
  for (const index of [0, 12, 25, 38, 45]) times.push(await answer(index))
  // The middle one: headless Safari paints without a graphics chip, and now and then stalls.
  expect(times.sort((a, b) => a - b)[2]).toBeLessThan(200)
  await expect(page.getByText('5 of 50 selected')).toBeVisible()

  // Only what is near the screen is drawn, and what is left behind is let go.
  await pages(page)
    .first()
    .evaluate((el) => el.scrollIntoView())
  await expect(pages(page).first().locator('canvas')).toHaveCount(1)
  expect(await drawn(page).count()).toBeLessThan(12)
  await expect(pages(page).last().locator('canvas')).toHaveCount(0)
  await pages(page)
    .last()
    .evaluate((el) => el.scrollIntoView())
  await expect(pages(page).last().locator('canvas')).toHaveCount(1)
  await expect(pages(page).first().locator('canvas')).toHaveCount(0)
  await expect.poll(() => drawn(page).count()).toBeLessThan(12)

  await drag(page, 0, 1)
  await expect(pages(page).first()).toContainText('Page 2')
  await expect(pages(page).nth(1)).toContainText('Page 1')
  await button(page, 'Move page 1 down').focus()
  await page.keyboard.press('Enter')
  await expect(pages(page).nth(2)).toContainText('Page 1')
  await expect(button(page, 'Move page 1 down')).toBeFocused()
})

test('PDFs dropped on Home reach the tool picked in the hub', async ({
  page,
  context,
  browserName,
}) => {
  await page.goto('/')
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([
      pdf('alpha'),
      pdf('beta'),
      { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Just text.') },
    ])
  await expect(page.getByRole('status')).toContainText('2 PDFs are ready')
  await expect(page.getByRole('status')).toContainText('notes.txt')
  const waiting = page.getByRole('list', { name: 'Waiting PDFs' }).getByRole('listitem')
  await expect(waiting).toContainText(['alpha.pdf', 'beta.pdf'])
  await expect(page.getByRole('link', { name: /Images to PDF/ })).toContainText('not PDFs')

  // Organize opens one, and the other stays where it was.
  await page.getByRole('link', { name: /Organize pages/ }).click()
  await expect(pages(page)).toHaveCount(2, SLOW)
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page)).toContainText('alpha.pdf')
  await expect(page.getByText('1 other PDF is still waiting')).toBeVisible()
  await page.goBack()
  await expect(waiting).toContainText(['beta.pdf'])

  if (browserName !== 'webkit') {
    // In another tab, it leaves this one's file alone.
    const other = context.waitForEvent('page')
    const link = page.getByRole('link', { name: /Organize pages/ })
    await link.click({ modifiers: ['ControlOrMeta'] })
    await (await other).close()
    await page.goForward()
    await expect(rows(page)).toContainText(['alpha.pdf'])
    await page.goBack()
  }

  // Picking it again takes the waiting one, in place of the last.
  await page.getByRole('link', { name: /Organize pages/ }).click()
  await expect(rows(page)).toContainText(['beta.pdf'])
  await expect(pages(page)).toHaveCount(3, SLOW)

  await button(page, 'Close').click()
  await expect(page.getByRole('heading', { name: 'Pick a category' })).toBeVisible()
  await choose(page, 'alpha', 'form')
  await page.getByRole('link', { name: /Compress PDF/ }).click()
  await expect(rows(page)).toContainText(['alpha.pdf', 'form.pdf'])

  await button(page, 'Close').click()
  await expect(page.getByRole('heading', { name: 'Pick a category' })).toBeVisible()
  await choose(page, 'chinese')
  await button(page, 'Clear waiting PDFs').click()
  await expect(waiting).toHaveCount(0)
  await expect(page.getByRole('status')).toBeFocused()
})

test('Home asks for no PDF code', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => asked.push(new URL(request.url()).pathname))
  await page.goto('/', { waitUntil: 'networkidle' })
  // "es-" is pdf-lib's chunk.
  expect(asked.filter((path) => /pdf|viewer|editor|\/es-/i.test(path))).toEqual([])
})

test('the built app keeps to its own origin and its CSP', async ({ page, context, baseURL }) => {
  test.slow()
  const asked: string[] = []
  context.on('request', (request) => asked.push(request.url()))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) =>
      console.error(`CSP: ${event.violatedDirective} ${event.blockedURI}`),
    )
  })
  await page.goto('/pdf/to-images')
  // Chinese text needs a character map, and the others our stand-in fonts.
  await choose(page, 'chinese', 'alpha', 'scan')
  await button(page, 'Convert 3 files').click()
  await expect(page.getByRole('button', { name: /^Save / })).toHaveCount(3, SLOW)

  await page.goto('/pdf/compress')
  await choose(page, 'form')
  await button(page, 'Convert 1 file').click()
  await expect(page.getByRole('button', { name: /^Save / })).toBeVisible(SLOW)

  expect(asked.some((url) => url.includes(`${PDFJS_ASSETS}cmaps/`))).toBe(true)
  expect(asked.some((url) => url.includes(`${PDFJS_ASSETS}standard_fonts/`))).toBe(true)
  const origin = new URL(baseURL!).origin
  expect(
    asked.filter((url) => !/^(blob|data):/.test(url) && new URL(url).origin !== origin),
  ).toEqual([])
})
