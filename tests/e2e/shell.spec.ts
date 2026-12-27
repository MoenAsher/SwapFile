import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { serveCore } from '../support/ffmpeg-core'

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
  page.locator('input[type=file]').first().setInputFiles(files)

/** A Pictures page with two finished rows, so the zip button shows, and one failed row. */
async function finishedPictures(page: Page) {
  const photo = readFileSync('tests/fixtures/photo.heic')
  await page.goto('/pictures')
  await choose(
    page,
    { name: LONG.replace('MTS', 'heic'), mimeType: '', buffer: photo },
    { name: 'b.heic', mimeType: '', buffer: photo },
    file('broken.jpg', '\xff\xd8\xff\x00'),
  )
  await page.getByRole('button', { name: 'Convert 3 files' }).click()
  await expect(page.getByRole('button', { name: 'Download all (.zip)' })).toBeVisible()
  await page.getByRole('button', { name: 'Dismiss: Some files failed' }).click()
}

/** Lets sheets finish sliding before anything is measured. */
const settled = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        // One that is dropped halfway, such as a closing sheet's, is over as well.
        .map((a) => a.finished.catch(() => {})),
    ),
  )

/** A Video page with a clip the engine has looked into. */
async function videoWithFile(page: Page) {
  const buffer = readFileSync('tests/fixtures/sample.mts')
  await page.goto('/video')
  await choose(page, { name: LONG, mimeType: '', buffer })
  await expect(page.getByText('Fast copy')).toBeVisible({ timeout: 60_000 })
}

/** Opens the batch's settings, which on a wide screen are always there. */
async function openSettings(page: Page) {
  // Not whether the button is there: just after a resize, the other layout's may still be.
  if (page.viewportSize()!.width >= 1024) return
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
}

/** Opens the batch's settings, with the Advanced box open. */
async function openAdvanced(page: Page) {
  await openSettings(page)
  await page.locator('summary', { hasText: 'Advanced' }).click()
  await settled(page)
}

/** Fakes a huge clip and presses Convert, so the memory warning opens. */
async function memoryWarning(page: Page) {
  await page.addInitScript(() => {
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!
    Object.defineProperty(File.prototype, 'size', {
      get(this: File) {
        return this.name.startsWith('huge') ? 3e9 : (size.get!.call(this) as number)
      },
    })
  })
  await page.goto('/video')
  await choose(page, file('huge.mts'))
  await page.getByRole('button', { name: 'Convert 1 file' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

/** An Audio page with one finished file, so its row has a player. */
async function finishedAudio(page: Page) {
  const buffer = readFileSync('tests/fixtures/tagged.mp3')
  await page.goto('/audio')
  await choose(page, { name: LONG.replace('MTS', 'mp3'), mimeType: '', buffer })
  await page.getByRole('button', { name: 'Convert 1 file' }).click()
  await expect(page.getByRole('button', { name: /^Save / })).toBeVisible({ timeout: 60_000 })
}

/** A Video page set to "Audio only", with the sound's settings and their Advanced box open. */
async function audioOnly(page: Page) {
  await videoWithFile(page)
  await openSettings(page)
  await page.getByRole('radio', { name: 'Audio only' }).check()
  await page.locator('summary', { hasText: 'Advanced' }).click()
  await settled(page)
}

const pdf = (fixture: string, name = `${fixture}.pdf`) => ({
  name,
  mimeType: '',
  buffer: readFileSync(`tests/fixtures/${fixture}.pdf`),
})

/** The PDF hub with files sent from Home. */
async function hubWithFiles(page: Page) {
  await page.goto('/')
  await choose(page, pdf('alpha', LONG.replace('MTS', 'pdf')), pdf('beta'))
  await expect(page.getByText('2 PDFs are ready')).toBeVisible()
}

/** Organize with a page turned and the new PDF made. */
async function organized(page: Page) {
  await page.goto('/pdf/organize')
  await choose(page, pdf('beta', LONG.replace('MTS', 'pdf')))
  await page.getByRole('button', { name: 'Turn page 1' }).click()
  await page.getByRole('button', { name: 'Organize PDF' }).click()
  await expect(page.getByRole('button', { name: /^Save / })).toBeVisible({ timeout: 60_000 })
  // The toast fades in, and half-faded text would fail the colour check.
  await settled(page)
}

async function organizeError(page: Page) {
  await page.goto('/pdf/organize')
  await choose(page, pdf('encrypted'))
  await expect(page.getByRole('alert')).toBeVisible({ timeout: 60_000 })
}

/** A tool with one finished row and one failed row. */
async function pdfResults(page: Page, tool: 'to-images' | 'compress') {
  await page.goto(`/pdf/${tool}`)
  await choose(page, pdf('alpha', LONG.replace('MTS', 'pdf')), pdf('encrypted'))
  await page.getByRole('button', { name: 'Convert 2 files' }).click()
  await expect(page.getByRole('button', { name: /^Save / })).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Dismiss: Some files failed' }).click()
}

/** Compress's settings with Strong chosen, which shows the most. */
async function strongSettings(page: Page) {
  await openSettings(page)
  await page.getByRole('radio', { name: 'Strong' }).check()
  await settled(page)
}

/** Axe faults on the page as it stands. */
async function faults(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations.map((v) => `${where} ${v.id}: ${v.nodes[0]?.html}`)
}

let problems: string[]
test.beforeEach(async ({ page, context }) => {
  await serveCore(context)
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    // WebKit's own audio controls log this on any page with a player, ours or not.
    if (m.type() === 'error' && !m.text().startsWith('Button failed to load, iconName = '))
      problems.push(m.text())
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
    expect(await faults(page, route)).toEqual([])
  }
})

test('finished pictures and every settings group have no accessibility faults', async ({
  page,
}, info) => {
  test.slow()
  await finishedPictures(page)
  expect(await faults(page, 'finished')).toEqual([])
  if (info.project.name !== 'desktop') await page.getByRole('button', { name: 'Settings' }).click()
  for (const group of ['Output', 'Quality', 'Size', 'Background', 'Privacy'])
    await expect(page.getByRole('group', { name: group, exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: 'Longest side' }).selectOption('custom')
  // Let the sheet finish sliding before colours are measured.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
  expect(await faults(page, 'settings')).toEqual([])
})

test('Video with files, Advanced, Customise and the warning have no accessibility faults', async ({
  page,
}) => {
  test.slow()
  await videoWithFile(page)
  expect(await faults(page, 'video')).toEqual([])
  await openAdvanced(page)
  expect(await faults(page, 'advanced')).toEqual([])
  await page.reload()
  await videoWithFile(page)
  await page.getByRole('button', { name: `Customise this file: ${LONG}` }).click()
  await page.getByRole('dialog').locator('summary', { hasText: 'Advanced' }).click()
  expect(await faults(page, 'customise')).toEqual([])
  await memoryWarning(page)
  expect(await faults(page, 'warning')).toEqual([])
})

test('Audio with a finished file, Advanced and "Audio only" have no accessibility faults', async ({
  page,
}) => {
  test.slow()
  await finishedAudio(page)
  expect(await faults(page, 'audio')).toEqual([])
  await openAdvanced(page)
  expect(await faults(page, 'audio advanced')).toEqual([])
  await audioOnly(page)
  expect(await faults(page, 'audio only')).toEqual([])
})

test('the PDF hub and pages with files have no accessibility faults', async ({ page }) => {
  test.slow()
  await hubWithFiles(page)
  expect(await faults(page, 'hub')).toEqual([])
  await organized(page)
  expect(await faults(page, 'organized')).toEqual([])
  await organizeError(page)
  expect(await faults(page, 'organize error')).toEqual([])
  for (const tool of ['to-images', 'compress'] as const) {
    await pdfResults(page, tool)
    expect(await faults(page, tool)).toEqual([])
    if (tool === 'compress') await strongSettings(page)
    else await openSettings(page)
    await settled(page)
    expect(await faults(page, `${tool} settings`)).toEqual([])
  }
})

/** No sideways scrolling, and nothing to press that is under 48px, in every given size. */
async function fits(page: Page, where: string) {
  const sizes: [number, number][] = [
    [320, 640],
    [375, 667],
    [768, 1024],
    [1024, 768],
    [1280, 800],
    [780, 360],
  ]
  const before = page.viewportSize()!
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    const report = () =>
      page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        small: [
          ...document.querySelectorAll('button, summary, nav a, header a, main ul a, footer a'),
        ]
          .map((el) => ({ box: el.getBoundingClientRect(), text: el.textContent }))
          .filter(({ box }) => box.width > 0 && (box.height < 47.5 || box.width < 47.5))
          .map(({ text }) => text),
      }))
    // Polled: the page lays itself out again a moment after it is resized.
    await expect
      .poll(report, { message: `${where} at ${width}x${height}` })
      .toEqual({ overflow: 0, small: [] })
  }
  await page.setViewportSize(before)
}

test('nothing scrolls sideways and tap targets are 48px, at every size', async ({ page }) => {
  test.slow()
  for (const route of ['/', '/video', '/pictures', '/pdf', '/about']) {
    if (route === '/pictures') await finishedPictures(page)
    else if (route === '/video') await videoWithFile(page)
    else await page.goto(route)
    await fits(page, route)
  }
})

test('the Video settings and dialogs fit at every size', async ({ page }) => {
  test.slow()
  await videoWithFile(page)
  await page.getByRole('button', { name: `Customise this file: ${LONG}` }).click()
  await page.getByRole('dialog').locator('summary', { hasText: 'Advanced' }).click()
  await fits(page, 'customise')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  // Gone, and its own Advanced box with it.
  await expect(page.locator('dialog', { hasText: 'Customise this file' })).toHaveCount(0)
  await openAdvanced(page)
  await fits(page, 'advanced')
  await memoryWarning(page)
  await fits(page, 'warning')
})

test('Audio and "Audio only" fit at every size', async ({ page }) => {
  test.slow()
  await finishedAudio(page)
  await fits(page, 'audio')
  await openAdvanced(page)
  await fits(page, 'audio advanced')
  await audioOnly(page)
  await fits(page, 'audio only')
})

test('the PDF hub and pages with files fit at every size', async ({ page }) => {
  test.slow()
  await hubWithFiles(page)
  await fits(page, 'hub')
  await organized(page)
  await fits(page, 'organized')
  await organizeError(page)
  await fits(page, 'organize error')
  for (const tool of ['to-images', 'compress'] as const) {
    await pdfResults(page, tool)
    await fits(page, tool)
    if (tool === 'compress') await strongSettings(page)
    else await openSettings(page)
    await settled(page)
    await fits(page, `${tool} settings`)
  }
})

test('Home sends mixed files to the right tools', async ({ page }) => {
  await page.goto('/')
  await choose(page, file('a.MTS'), file('b.mts'), file('photo.heic'), file('notes.txt'))
  await expect(page).toHaveURL('/video')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByRole('status')).toHaveText(
    "notes.txt isn't a type Swapfile can use. 1 file is waiting in Pictures.",
  )
})

test('Home explains a file it cannot use', async ({ page }) => {
  await page.goto('/')
  await choose(page, file('letter.docx'))
  await expect(page.getByRole('status')).toHaveText("letter.docx isn't a type Swapfile can use.")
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

test('tool pages sit in a window whose Close button goes Home', async ({ page }) => {
  for (const [route, title] of [
    ['/video', 'Video converter'],
    ['/pictures', 'Picture converter'],
    ['/audio', 'Audio converter'],
    ['/pdf', 'PDF tools'],
    ['/pdf/merge', 'Merge PDFs'],
  ] as const) {
    await page.goto(route)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await page.getByRole('button', { name: 'Close' }).click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Pick a category' })).toBeFocused()
  }
})

test('Minimise collapses the settings panel on desktop only', async ({ page }, info) => {
  await page.goto('/video')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const minimise = page.getByRole('button', { name: 'Minimise settings panel' })
  if (info.project.name !== 'desktop') return expect(minimise).toHaveCount(0)
  await minimise.click()
  await expect(page.getByRole('radio', { name: 'MOV' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Restore settings panel' }).click()
  await expect(page.getByRole('radio', { name: 'MOV' })).toBeVisible()
})

test('the progress blocks do not move under reduced motion', async ({ page }) => {
  // No engine yet, so put a job into "preparing" through the dev server's copy of the store.
  const source = `http://localhost:${Number(process.env.E2E_PORT ?? 4173) + 2}`
  await page.goto(`${source}/video`)
  await choose(page, file('a.mts'))
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await page.evaluate(async () => {
    const path = '/src/queue/store.ts'
    const { useQueue } = await import(/* @vite-ignore */ path)
    const { jobs, updateJob } = useQueue.getState()
    updateJob(jobs[0].id, { status: 'preparing' })
  })
  const bar = page.getByRole('progressbar', { name: 'Converting a.mts' })
  await expect(bar).toBeVisible()
  const animations = () => bar.evaluate((el) => el.getAnimations({ subtree: true }).length)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(animations).toBeGreaterThan(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(animations).toBe(0)
})
