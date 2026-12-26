import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const ROUTES = [
  '/',
  '/video',
  '/pictures',
  '/audio',
  '/about',
  '/pdf',
  ...'merge split organize from-images to-images compress number watermark'
    .split(' ')
    .map((t) => `/pdf/${t}`),
]
const file = (name: string, body = 'x') => ({
  name,
  mimeType: '',
  buffer: Buffer.from(body, 'latin1'),
})
const LONG = 'a-really-long-camera-file-name-that-will-not-fit-on-a-phone-screen.MTS'
const choose = (page: Page, ...files: ReturnType<typeof file>[]) =>
  page.locator('input[type=file]').setInputFiles(files)

let problems: string[]
test.beforeEach(({ page }) => {
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
})
test.afterEach(() => expect(problems).toEqual([]))

test('isolation matches the headers the project runs with', async ({ page }, info) => {
  await page.goto('/')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(info.project.name !== 'no-isolation')
})

test('every route opens directly, with one heading and no accessibility faults', async ({
  page,
}) => {
  test.slow()
  for (const route of ROUTES) {
    await page.goto(route)
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.map((v) => `${route} ${v.id}: ${v.nodes[0]?.html}`)).toEqual([])
  }
})

test('nothing scrolls sideways and tap targets are 48px, at every size', async ({ page }) => {
  test.slow()
  const sizes: [number, number][] = [
    [320, 640],
    [375, 667],
    [768, 1024],
    [1024, 768],
    [1280, 800],
    [780, 360],
  ]
  for (const route of ['/', '/video', '/pdf', '/about']) {
    await page.goto(route)
    if (route === '/video') await choose(page, file(LONG))
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      const report = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        small: [...document.querySelectorAll('button, nav a, header a, main ul a, footer a')]
          .map((el) => ({ box: el.getBoundingClientRect(), text: el.textContent }))
          .filter(({ box }) => box.width > 0 && (box.height < 47.5 || box.width < 47.5))
          .map(({ text }) => text),
      }))
      expect(report, `${route} at ${width}x${height}`).toEqual({ overflow: 0, small: [] })
    }
  }
})

test('Home sends mixed files to the right tools', async ({ page }) => {
  await page.goto('/')
  await choose(page, file('a.MTS'), file('b.mts'), file('photo.heic'), file('notes.txt'))
  await expect(page).toHaveURL('/video')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByRole('status')).toHaveText(
    "notes.txt isn't a type Recast can use. 1 file is waiting in Pictures.",
  )
})

test('Home explains a file it cannot use', async ({ page }) => {
  await page.goto('/')
  await choose(page, file('letter.docx'))
  await expect(page.getByRole('status')).toHaveText("letter.docx isn't a type Recast can use.")
  await expect(page).toHaveURL('/')
})

test('a PDF from Home follows the user into the PDF tool they pick', async ({ page }) => {
  await page.goto('/')
  await choose(page, file('report.pdf', '%PDF-1.7'))
  await expect(page.getByRole('status')).toContainText('1 PDF is ready')
  await page.getByRole('link', { name: 'Split PDF' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Split PDF' })).toBeVisible()
  await expect(page.getByRole('listitem')).toContainText('report.pdf')
})

test('files can be added, removed and cleared', async ({ page }) => {
  await page.goto('/video')
  await expect(page.getByText('No files yet.')).toBeVisible()
  await choose(page, file('a.mts'), file('b.mts'), file('c.mts'))
  await expect(page.getByRole('button', { name: 'Convert 3 files' })).toBeVisible()
  await page.getByRole('button', { name: 'Remove b.mts' }).click()
  await expect(page.getByRole('listitem')).toHaveText([/a\.mts/, /c\.mts/])
  await page.getByRole('button', { name: 'Clear list' }).click()
  await expect(page.getByText('No files yet.')).toBeVisible()
})

test('drag and drop adds files', async ({ page }) => {
  await page.goto('/pictures')
  const data = await page.evaluateHandle(() => {
    const d = new DataTransfer()
    d.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'logo.svg'))
    return d
  })
  await page.getByTestId('drop-zone').dispatchEvent('drop', { dataTransfer: data })
  await expect(page.getByRole('listitem')).toContainText('logo.svg')
})

test('the output format is kept, from the sheet on phones or the panel on desktop', async ({
  page,
}, info) => {
  await page.goto('/video')
  await choose(page, file('a.mts'))
  if (info.project.name === 'desktop') {
    await page.getByRole('radio', { name: 'MOV' }).check()
  } else {
    const open = page.getByRole('button', { name: 'Settings' })
    await open.click()
    await page.getByRole('dialog').getByRole('radio', { name: 'MOV' }).check()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    await open.click()
  }
  await expect(page.getByRole('radio', { name: 'MOV' })).toBeChecked()
})
