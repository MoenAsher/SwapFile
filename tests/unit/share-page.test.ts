// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Share from '../../src/pages/Share'

const takeSharedFiles = vi.fn<() => Promise<File[]>>()
const takeIn = vi.fn<(files: File[]) => Promise<{ path?: string; notice: string }>>()
vi.mock('../../src/pwa/sharedFiles', () => ({ takeSharedFiles: () => takeSharedFiles() }))
vi.mock('../../src/features/intake', () => ({ takeIn: (files: File[]) => takeIn(files) }))

let root: Root
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.resetAllMocks()
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})

function Videos() {
  const { state } = useLocation()
  return createElement('p', null, `Videos: ${(state as { notice: string }).notice}`)
}

/** Under Strict Mode, which mounts effects twice. */
const open = (path: string) =>
  act(async () =>
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(
          MemoryRouter,
          { initialEntries: [path] },
          createElement(
            Routes,
            null,
            createElement(Route, { path: '/share', element: createElement(Share) }),
            createElement(Route, { path: '/video', element: createElement(Videos) }),
          ),
        ),
      ),
    ),
  )
const text = () => document.body.textContent

describe('the page for shared files', () => {
  it('takes the files once and makes way for their tool', async () => {
    const files = [new File(['x'], 'a.mts')]
    takeSharedFiles.mockResolvedValue(files)
    takeIn.mockResolvedValue({ path: '/video', notice: 'Note.' })
    await open('/share')
    expect(takeSharedFiles).toHaveBeenCalledTimes(1)
    expect(takeIn).toHaveBeenCalledExactlyOnceWith(files)
    expect(text()).toBe('Videos: Note.')
  })

  it('says so when nothing is waiting, with the focus on the heading', async () => {
    takeSharedFiles.mockResolvedValue([])
    takeIn.mockResolvedValue({ notice: '' })
    await open('/share')
    expect(text()).toContain('There are no shared files waiting.')
    expect(document.querySelector('a')?.getAttribute('href')).toBe('/')
    expect(document.activeElement?.tagName).toBe('H1')
  })

  it('says why when the files could not be opened', async () => {
    takeSharedFiles.mockRejectedValue(new Error('blocked'))
    await open('/share')
    expect(text()).toContain("The shared files couldn't be opened.")
  })

  it('asks to open the app first when the share could not stay on the device', async () => {
    await open('/share?reopen=1')
    expect(text()).toContain(
      'Swapfile needs to be opened once before sharing to it. Open it, then share your files again.',
    )
    expect(document.querySelector('a')?.getAttribute('href')).toBe('/')
    expect(takeSharedFiles).not.toHaveBeenCalled()
  })

  it("shows the worker's reason and leaves the waiting files alone", async () => {
    await open('/share?problem=storage')
    expect(text()).toContain("The shared files couldn't be saved.")
    expect(takeSharedFiles).not.toHaveBeenCalled()
  })
})
