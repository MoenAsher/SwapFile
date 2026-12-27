// Accessibility and keyboard use across every page, in the states the other specs don't measure:
// each at 320, 360 and 1280px, then walked with the Tab key.
import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { serveCore } from '../support/ffmpeg-core'
import { expect, test, type Page } from '../support/test'
import { isNoise } from '../support/noise'

const SIZES: [number, number][] = [
  [320, 640],
  [360, 780],
  [1280, 800],
]
const TOOL_SLUGS = 'merge split organize from-images to-images compress number watermark'.split(' ')
const ROUTES = [
  '/',
  '/video',
  '/pictures',
  '/audio',
  '/pdf',
  ...TOOL_SLUGS.map((slug) => `/pdf/${slug}`),
  '/about',
  '/share',
  '/share?reopen=1',
  '/nothing-here',
]
/** Engine loading and converting take longer than the usual wait. */
const SLOW = { timeout: 90_000 }

const fixture = (name: string) => ({
  name,
  mimeType: '',
  buffer: readFileSync(`tests/fixtures/${name}`),
})
const choose = (page: Page, ...files: ReturnType<typeof fixture>[]) =>
  page.locator('input[type=file]').first().setInputFiles(files)
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })

/** Lets sheets and balloons finish moving before anything is measured. */
const settled = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    ),
  )

async function axe(page: Page, where: string) {
  // A page's own styles can arrive after its first elements. WebKit would be measured without them.
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')].every((l) => l.sheet),
  )
  await settled(page)
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => `${where} ${v.id}: ${v.nodes[0]?.html}`)).toEqual([])
}

/** Runs the check at each width, then puts the project's own screen back. */
async function atEachSize(page: Page, check: (width: number) => Promise<void>) {
  const before = page.viewportSize()!
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    await check(width)
  }
  await page.setViewportSize(before)
  // The page lays itself out again a moment later.
  if (before.width < 1024) await expect(page.locator('aside')).toHaveCount(0)
}

const scan = (page: Page, where: string) =>
  atEachSize(page, (width) => axe(page, `${where} at ${width}`))

/** The settings, open with every "Advanced" box: in the sheet on a phone, beside the list if wide. */
const scanSettings = (page: Page, where: string) =>
  atEachSize(page, async (width) => {
    const wide = width >= 1024
    const scope = wide ? page.locator('aside') : page.locator('dialog[open]')
    if (!wide) await button(page, 'Settings').click()
    await expect(scope).toBeVisible()
    for (const summary of await scope.locator('details:not([open]) > summary').all())
      await summary.click()
    await axe(page, `${where} settings at ${width}`)
    if (!wide) await button(page, 'Done').click()
  })

interface Stop {
  index: number
  name: string
  ring: boolean
  hidden: boolean
}

/**
 * Tabs through the page, or through the open dialog, from its first control until the focus comes
 * round again. Every control must be reached once, in the order of the document, with a focus ring
 * that nothing covers.
 */
async function walk(page: Page, where: string, webkit: boolean) {
  await settled(page)
  const expected = await page.evaluate((webkit) => {
    const scope = document.querySelector('dialog[open]') ?? document.body
    const radios = new Set<string>()
    const found = [
      ...scope.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, summary, audio[controls], video[controls], [tabindex]',
      ),
    ].filter((el) => {
      // Safari never tabs to a colour well. That is its own rule, not the page's.
      if (webkit && el.matches('input[type=color]')) return false
      if (el.tabIndex < 0 || el.matches(':disabled') || el.closest('[inert], dialog:not([open])'))
        return false
      // A clipped skip link counts; what is hidden or inside a closed box doesn't.
      if (!el.checkVisibility({ visibilityProperty: true })) return false
      if (el instanceof HTMLInputElement && el.type === 'radio') {
        const group = [...scope.querySelectorAll<HTMLInputElement>(`input[name="${el.name}"]`)]
        const stop = group.find((r) => r.checked) ?? group[0]
        if (el !== stop || radios.has(el.name)) return false
        radios.add(el.name)
      }
      return true
    })
    found.forEach((el, i) => (el.dataset.stop = String(i)))
    found[0]?.focus()
    return found.map(
      (el) =>
        `${el.tagName} ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40)}`,
    )
  }, webkit)
  const here = () =>
    page.evaluate((): Stop | null => {
      const el = document.activeElement as HTMLElement | null
      if (!el?.dataset.stop) return null
      // Radios drawn as segments have their ring on the drawing beside them.
      const ringed = [el, el.nextElementSibling].some((candidate) => {
        if (!candidate) return false
        const style = getComputedStyle(candidate)
        return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
      })
      const box = el.getBoundingClientRect()
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return {
        index: Number(el.dataset.stop),
        name: el.dataset.stop,
        // The browser draws these itself, inside its own controls.
        ring: ringed || el instanceof HTMLMediaElement,
        hidden: !el.closest('.taskbar') && Boolean(hit?.closest('.taskbar')),
      }
    })

  const seen: number[] = []
  const bad: string[] = []
  // Once round, and back to the first. A media player takes several presses to get past.
  for (let press = 0, last = 0; press <= expected.length + 30; press++) {
    await page.keyboard.press(webkit ? 'Alt+Tab' : 'Tab')
    const stop = await here()
    if (!stop || (stop.index === last && expected.length > 1)) continue
    last = stop.index
    seen.push(stop.index)
    if (!stop.ring) bad.push(`no focus ring: ${expected[stop.index]}`)
    if (stop.hidden) bad.push(`behind the taskbar: ${expected[stop.index]}`)
    if (stop.index === 0) break
  }
  await page.evaluate(() =>
    document.querySelectorAll('[data-stop]').forEach((el) => el.removeAttribute('data-stop')),
  )
  const wanted = expected.map((_, i) => expected[(i + 1) % expected.length])
  expect(
    seen.map((i) => expected[i]),
    `${where}: tab order`,
  ).toEqual(wanted)
  expect(bad, where).toEqual([])
}

/**
 * Waits until no dialog is open and the page has heard of it: the close event, which takes some
 * dialogs out of the page, comes a moment later.
 */
async function shut(page: Page) {
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 50))),
  )
}

/**
 * Opens a dialog from the keyboard, scans and walks it, and shuts it with Escape and then with each
 * of its closing buttons. The focus must come back to what opened it.
 */
async function dialogue(
  page: Page,
  where: string,
  opener: ReturnType<typeof button>,
  closers: string[],
  webkit: boolean,
) {
  const dialog = page.locator('dialog[open]')
  const closed = () => shut(page)
  const open = async () => {
    await opener.focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
  }
  await open()
  for (const [width, height] of SIZES.slice(0, 2)) {
    // A sheet goes away on a wide screen, so only the phone widths are tried with it open.
    await page.setViewportSize({ width, height })
    await axe(page, `${where} at ${width}`)
  }
  await walk(page, where, webkit)
  await page.keyboard.press('Escape')
  await closed()
  await expect(opener).toBeFocused()
  for (const name of closers) {
    await open()
    await dialog.getByRole('button', { name, exact: true }).press('Enter')
    await closed()
    await expect(opener, `${where}: after ${name}`).toBeFocused()
  }
}

/** The same, for a dialog that is also shown on wide screens. */
async function wideDialogue(
  page: Page,
  where: string,
  opener: ReturnType<typeof button>,
  closers: string[],
  webkit: boolean,
) {
  const before = page.viewportSize()!
  await page.setViewportSize({ width: 1280, height: 800 })
  await opener.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog[open]')).toBeVisible()
  await axe(page, `${where} at 1280`)
  await page.keyboard.press('Escape')
  await shut(page)
  await expect(opener).toBeFocused()
  await dialogue(page, where, opener, closers, webkit)
  await page.setViewportSize(before)
}

/** On phones, the settings sheet by keyboard. */
async function settingsSheet(page: Page, where: string, webkit: boolean) {
  if (page.viewportSize()!.width >= 1024) return
  const before = page.viewportSize()!
  await dialogue(page, `${where} sheet`, button(page, 'Settings'), ['Done'], webkit)
  await page.setViewportSize(before)
}

let problems: string[]
test.beforeEach(async ({ page, context }) => {
  await serveCore(context)
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    // WebKit's own audio controls log this on any page with a player, ours or not.
    if (m.type() === 'error' && !isNoise(m.text())) problems.push(m.text())
  })
})
test.afterEach(() => expect(problems).toEqual([]))

test('every route, empty, at every width and by keyboard', async ({ page, browserName }) => {
  test.setTimeout(240_000)
  for (const route of ROUTES) {
    await page.goto(route)
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    await scan(page, route)
    await walk(page, route, browserName === 'webkit')
  }
})

test('the skip link and the navigation move the focus where they say', async ({
  page,
  browserName,
}) => {
  await page.goto('/')
  const skip = page.getByRole('link', { name: 'Skip to content' })
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await page.getByRole('link', { name: 'About', exact: true }).press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
})

/** It goes by itself after a while, which would change the tab order in the middle of a walk. */
async function dismissToast(page: Page) {
  const dismiss = button(page, 'Dismiss: Conversion complete')
  // By script, and only if it is still there.
  for (const toast of await dismiss.all()) await toast.dispatchEvent('click').catch(() => {})
  await expect(dismiss).toHaveCount(0)
}

test('Video with a finished clip and its dialogs', async ({ page, browserName }) => {
  test.setTimeout(240_000)
  const webkit = browserName === 'webkit'
  await page.goto('/video')
  await choose(page, fixture('sample.mts'))
  await expect(page.getByText('Fast copy')).toBeVisible(SLOW)
  await scan(page, 'video with a file')
  await scanSettings(page, 'video')
  await button(page, 'Convert 1 file').press('Enter')
  await expect(button(page, 'Save sample.mp4')).toBeVisible(SLOW)
  await expect(button(page, 'Convert again')).toBeFocused()
  await dismissToast(page)
  await scan(page, 'video finished')
  await walk(page, 'video finished', webkit)
  await settingsSheet(page, 'video', webkit)
  await wideDialogue(page, 'preview', button(page, 'Preview sample.mp4'), ['Close'], webkit)
  // Last: new settings throw the finished result away.
  await wideDialogue(
    page,
    'customise video',
    button(page, 'Customise this file: sample.mts'),
    ['Use these settings', 'Cancel'],
    webkit,
  )
})

test('Pictures with finished and failed rows and their dialogs', async ({ page, browserName }) => {
  test.setTimeout(240_000)
  const webkit = browserName === 'webkit'
  await page.goto('/pictures')
  await choose(page, fixture('photo.heic'), fixture('photo.jpg'), {
    name: 'broken.jpg',
    mimeType: '',
    buffer: Buffer.from('\xff\xd8\xff\x00', 'latin1'),
  })
  await scanSettings(page, 'pictures')
  await button(page, 'Convert 3 files').press('Enter')
  await expect(button(page, 'Download all (.zip)')).toBeVisible(SLOW)
  await button(page, 'Dismiss: Some files failed').click()
  await button(page, 'Details').click()
  await scan(page, 'pictures finished')
  await walk(page, 'pictures finished', webkit)

  // Making the zip must not lose the place.
  const zip = button(page, 'Download all (.zip)')
  const saving = page.waitForEvent('download')
  await zip.press('Enter')
  await saving
  await expect(zip).toBeFocused()

  await settingsSheet(page, 'pictures', webkit)
  await wideDialogue(page, 'preview', button(page, 'Preview photo.jpg'), ['Close'], webkit)
  // Last: new settings throw the finished result away.
  await wideDialogue(
    page,
    'customise picture',
    button(page, 'Customise this file: photo.jpg'),
    ['Use these settings', 'Cancel'],
    webkit,
  )
})

test('Audio with a finished file', async ({ page, browserName }) => {
  test.setTimeout(240_000)
  const webkit = browserName === 'webkit'
  await page.goto('/audio')
  await choose(page, fixture('tagged.mp3'))
  await scanSettings(page, 'audio')
  await button(page, 'Convert 1 file').press('Enter')
  await expect(button(page, /^Save /)).toBeVisible(SLOW)
  await dismissToast(page)
  await scan(page, 'audio finished')
  await walk(page, 'audio finished', webkit)
  await settingsSheet(page, 'audio', webkit)
  await wideDialogue(
    page,
    'customise audio',
    button(page, 'Customise this file: tagged.mp3'),
    ['Use these settings', 'Cancel'],
    webkit,
  )
})

test('PDFs waiting in the hub', async ({ page, browserName }) => {
  await page.goto('/')
  await choose(page, fixture('alpha.pdf'), fixture('beta.pdf'))
  await expect(page.getByText('2 PDFs are ready')).toBeVisible()
  await scan(page, 'hub with files')
  await walk(page, 'hub with files', browserName === 'webkit')
})

interface PdfState {
  files: string[]
  settings?: boolean
  prepare?: (page: Page) => Promise<void>
  start: string
}

/** Opens the settings if they are in a sheet, changes something, and shuts it again. */
async function change(page: Page, act: () => Promise<unknown>) {
  const phone = page.viewportSize()!.width < 1024
  if (phone) await button(page, 'Settings').click()
  await act()
  if (phone) await button(page, 'Done').click()
}

const PDF_STATES: Record<string, PdfState> = {
  merge: { files: ['alpha.pdf', 'beta.pdf'], start: 'Merge 2 PDFs' },
  split: {
    files: ['beta.pdf'],
    settings: true,
    prepare: (page) => change(page, () => page.getByRole('radio', { name: 'Every page' }).check()),
    start: 'Split PDF',
  },
  organize: {
    files: ['beta.pdf'],
    prepare: (page) => button(page, 'Turn page 1').click(),
    start: 'Organize PDF',
  },
  'from-images': { files: ['photo.jpg', 'transparent.png'], settings: true, start: 'Make PDF' },
  'to-images': { files: ['alpha.pdf', 'encrypted.pdf'], settings: true, start: 'Convert 2 files' },
  compress: { files: ['alpha.pdf', 'encrypted.pdf'], settings: true, start: 'Convert 2 files' },
  number: { files: ['alpha.pdf'], settings: true, start: 'Convert 1 file' },
  watermark: {
    files: ['alpha.pdf'],
    settings: true,
    prepare: (page) =>
      change(page, () => page.getByRole('textbox', { name: 'Text' }).fill('Draft')),
    start: 'Convert 1 file',
  },
}

for (const [slug, state] of Object.entries(PDF_STATES))
  test(`PDF ${slug} with files and finished`, async ({ page, browserName }) => {
    test.setTimeout(240_000)
    const webkit = browserName === 'webkit'
    await page.goto(`/pdf/${slug}`)
    await choose(page, ...state.files.map(fixture))
    await expect(button(page, 'Clear list')).toBeVisible()
    if (slug === 'organize') await expect(button(page, 'Turn page 1')).toBeVisible(SLOW)
    if (state.settings) await scanSettings(page, slug)
    await state.prepare?.(page)
    await scan(page, `${slug} with files`)
    await button(page, state.start).press('Enter')
    await expect(button(page, /^Save /).first()).toBeVisible(SLOW)
    const failed = button(page, 'Dismiss: Some files failed')
    if (state.files.includes('encrypted.pdf')) await failed.click()
    await dismissToast(page)
    await scan(page, `${slug} finished`)
    await walk(page, `${slug} finished`, webkit)
    if (state.settings) await settingsSheet(page, slug, webkit)
  })

/** A clip that claims to be too big for any device. */
async function hugeClip(page: Page) {
  await page.addInitScript(() => {
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!
    Object.defineProperty(File.prototype, 'size', {
      get(this: File) {
        return this.name.startsWith('huge') ? 3e9 : (size.get!.call(this) as number)
      },
    })
  })
  await page.goto('/video')
  await choose(page, { ...fixture('sample.mts'), name: 'huge.mts' })
}

test('the memory warning gives the focus back, or passes it on', async ({ page, browserName }) => {
  test.setTimeout(240_000)
  await hugeClip(page)
  const convert = button(page, 'Convert 1 file')
  await wideDialogue(page, 'memory warning', convert, ['Cancel'], browserName === 'webkit')
  // Going ahead takes the button away. The focus moves to what replaces it.
  await convert.press('Enter')
  await button(page, 'Try anyway').press('Enter')
  await expect(page.locator('.taskbar button:focus')).toHaveCount(1)
})

test('the interrupted conversion dialog', async ({ page, browserName }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'unfinished-2-video',
      JSON.stringify({
        tool: 'video',
        batch: { preset: 'fast' },
        files: Array.from({ length: 7 }, (_, i) => ({ name: `clip-${i}.mts`, size: 1 })),
        done: 2,
      }),
    )
  })
  await page.goto('/video')
  const dialog = page.getByRole('dialog', { name: 'Conversion interrupted' })
  await expect(dialog).toBeVisible()
  await scan(page, 'recovery')
  await walk(page, 'recovery', browserName === 'webkit')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  // Nothing opened it, so the page is simply usable again.
  await button(page, 'Choose files').focus()
  await expect(button(page, 'Choose files')).toBeFocused()
})

test('Clear cached engines, at every width', async ({ page, browserName }) => {
  await page.goto('/about')
  await wideDialogue(
    page,
    'clear engines',
    button(page, 'Clear cached engines'),
    ['Cancel'],
    browserName === 'webkit',
  )
})

test('the update balloon and its restart question', async ({ page, browserName }) => {
  // The dev server's copy of the module, so that no new release is needed to see it.
  const source = `http://localhost:${Number(process.env.E2E_PORT ?? 4173) + 2}`
  await page.goto(`${source}/pictures`)
  await choose(page, fixture('photo.jpg'))
  await expect(button(page, 'Clear list')).toBeVisible()
  await page.evaluate(async () => {
    const path = '/src/pwa/update-offer.tsx'
    const { offerUpdate } = await import(/* @vite-ignore */ path)
    offerUpdate({ waiting: { postMessage: () => {} } })
  })
  await expect(page.getByText('New version ready')).toBeVisible()
  await scan(page, 'update balloon')
  await wideDialogue(
    page,
    'restart question',
    button(page, 'Restart').first(),
    ['Cancel'],
    browserName === 'webkit',
  )
})
