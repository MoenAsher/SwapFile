// Files shared from another app. A form on a page of the app posts them as Android would.
import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { SHARE_FIELD, SHARE_PATH } from '../../src/pwa/messages'
import { goOffline, install, test, type Host } from '../support/host'
import { expect, type Page } from '../support/test'

const file = (name: string, mimeType: string) => ({
  name,
  mimeType,
  buffer: readFileSync(`tests/fixtures/${name}`),
})
/** What a form sends for a file of no known type. */
const UNTYPED = 'application/octet-stream'

async function share(page: Page, ...files: ReturnType<typeof file>[]) {
  await page.evaluate(
    ([action, name]) => {
      const form = document.createElement('form')
      Object.assign(form, { method: 'post', action, enctype: 'multipart/form-data' })
      const input = document.createElement('input')
      Object.assign(input, { type: 'file', id: 'shared', name, multiple: true })
      form.append(input)
      document.body.append(form)
    },
    [SHARE_PATH, SHARE_FIELD] as const,
  )
  const input = page.locator('#shared')
  if (files.length) await input.setInputFiles(files)
  await input.evaluate((element: HTMLInputElement) => element.form!.submit())
}

const listed = (page: Page) =>
  page.getByRole('list', { name: 'Files to convert' }).getByRole('listitem')
/** By way of Home, as on a phone. A new load would empty the lists. */
async function open(page: Page, tool: string) {
  await page.getByRole('link', { name: 'Swapfile', exact: true }).click()
  await page.getByRole('main').getByRole('link', { name: tool }).click()
}
const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })

/** How many files are still waiting in IndexedDB. */
const waiting = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open('swapfile-shared')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const database = request.result
          if (!database.objectStoreNames.contains('files')) return resolve(0)
          const count = database.transaction('files').objectStore('files').count()
          count.onsuccess = () => resolve(count.result)
          count.onerror = () => reject(count.error)
          database.close()
        }
      }),
  )

/** Nothing but plain downloads may have reached the host. */
const expectNothingSent = (host: Host) =>
  expect(host.requests.filter((r) => r.method !== 'GET' || r.bytes > 0)).toEqual([])

test.describe('through the service worker', () => {
  test.use({ serviceWorkers: 'allow' })
  // Sharing to an installed web app is Android's. WebKit has no share target to stand in for.
  test.skip(({ browserName }) => browserName !== 'chromium', 'Android only.')
  test.beforeEach(({}, info) => {
    test.skip(info.project.name === 'no-isolation', 'The tests bring their own host and headers.')
  })

  test('mixed files go to their tools, once', async ({ page, host }) => {
    await install(page, host)
    await share(
      page,
      file('sample.mts', 'video/mp2t'),
      file('clip.mp4', 'video/mp4'),
      file('photo.jpg', 'image/jpeg'),
      file('alpha.pdf', 'application/pdf'),
    )

    await expect(h1(page, 'Video converter')).toBeVisible()
    await expect(page).toHaveURL(`${host.url}/video`)
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
    await expect(listed(page)).toHaveCount(2)
    await expect(page.getByText('1 file is waiting in Pictures.')).toBeVisible()
    await expect(page.getByText('1 file is waiting in PDFs.')).toBeVisible()
    expect(await waiting(page)).toBe(0)

    await open(page, 'Pictures')
    await expect(listed(page)).toHaveCount(1)
    await expect(listed(page)).toContainText('photo.jpg')
    await open(page, 'PDFs')
    await expect(page.getByRole('list', { name: 'Waiting PDFs' })).toContainText('alpha.pdf')

    await open(page, 'Videos')
    await page.reload()
    await expect(h1(page, 'Video converter')).toBeVisible()
    await expect(listed(page)).toHaveCount(0)
    expect(await waiting(page)).toBe(0)
    expectNothingSent(host)
  })

  test('a reload brings back neither the files nor what was said about them', async ({
    page,
    host,
  }) => {
    await install(page, host)
    const [clip, pdf] = [file('sample.mts', UNTYPED), file('alpha.pdf', 'application/pdf')]
    await share(page, clip, { ...clip, name: 'two.mts' }, pdf)
    const note = page.getByText('1 file is waiting in PDFs.')
    await expect(note).toBeVisible()
    await page.reload()
    await expect(page.getByText('No files yet.')).toBeVisible()
    await expect(note).toHaveCount(0)
  })

  test('the shared page leaves no history behind', async ({ page, host }) => {
    await install(page, host)
    await share(page, file('sample.mts', 'video/mp2t'))
    await expect(listed(page)).toHaveCount(1)
    await page.goBack()
    await expect(page).toHaveURL(`${host.url}/`)
    await expect(h1(page, 'Pick a category')).toBeVisible()
  })

  test('one PDF waits in the PDF hub', async ({ page, host }) => {
    await install(page, host)
    await share(page, file('alpha.pdf', 'application/pdf'))
    await expect(h1(page, 'PDF tools')).toBeVisible()
    await expect(page.getByText('1 PDF is ready.')).toBeVisible()
    await expect(page.getByRole('list', { name: 'Waiting PDFs' })).toContainText('alpha.pdf')
    expectNothingSent(host)
  })

  test('a camera clip with no type opens Videos', async ({ page, host }) => {
    await install(page, host)
    await share(page, file('sample.mts', UNTYPED))
    await expect(h1(page, 'Video converter')).toBeVisible()
    await expect(listed(page)).toContainText('sample.mts')
    expectNothingSent(host)
  })

  test('an unsupported file and an empty share give a sentence', async ({ page, host }) => {
    await install(page, host)
    const notes = { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('words') }
    await share(page, notes)
    await expect(h1(page, 'Shared files')).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: 'notes.txt' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Go to Home' })).toBeVisible()
    expect(await waiting(page)).toBe(0)

    await share(page)
    await expect(page.getByText('No files arrived with that share.')).toBeVisible()
    await page.getByRole('link', { name: 'Go to Home' }).click()
    await expect(h1(page, 'Pick a category')).toBeVisible()
    expectNothingSent(host)
  })

  test('a share that cannot be stored gives a sentence', async ({ page, context, host }) => {
    await install(page, host)
    const [worker] = context.serviceWorkers()
    await worker!.evaluate(() => {
      IDBObjectStore.prototype.add = () => {
        throw new DOMException('Full.', 'QuotaExceededError')
      }
    })
    await share(page, file('alpha.pdf', 'application/pdf'))
    await expect(page).toHaveURL(`${host.url}${SHARE_PATH}?problem=storage`)
    await expect(page.getByText("The shared files couldn't be saved.")).toBeVisible()
    expect(await waiting(page)).toBe(0)
    expectNothingSent(host)
  })

  test('files the page cannot read back give a sentence', async ({ page, host }) => {
    await install(page, host)
    await page.addInitScript(() => {
      indexedDB.open = () => {
        throw new DOMException('Blocked.', 'SecurityError')
      }
    })
    await share(page, file('alpha.pdf', 'application/pdf'))
    await expect(page.getByText("The shared files couldn't be opened.")).toBeVisible()
    await expect(page.getByRole('link', { name: 'Go to Home' })).toBeVisible()
    expectNothingSent(host)
  })

  test('sharing works without a network', async ({ page, context, host }) => {
    await install(page, host)
    await goOffline(context, host)
    await share(page, file('sample.mts', UNTYPED), file('photo.jpg', 'image/jpeg'))
    await expect(h1(page, 'Video converter')).toBeVisible()
    await expect(listed(page)).toContainText('sample.mts')
    await open(page, 'Pictures')
    await expect(listed(page)).toContainText('photo.jpg')
    expectNothingSent(host)
  })
})

test('opened by hand, it is a page like any other', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (m) => void (m.type() === 'error' && errors.push(m.text())))
  await page.goto(SHARE_PATH)
  await expect(page.getByText('There are no shared files waiting.')).toBeVisible()
  await expect(page).toHaveTitle('Shared files | Swapfile')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(h1(page, 'Shared files')).toBeFocused()
  await expect(page.getByRole('link', { name: 'Go to Home' })).toBeVisible()
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations).toEqual([])
  expect(errors).toEqual([])
})
