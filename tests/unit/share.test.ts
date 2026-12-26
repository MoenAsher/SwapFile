// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canShareFiles, saveFile, shareFiles } from '../../src/lib/share'

const files = [
  { name: 'a.JPG', blob: new Blob(['x']) },
  { name: 'b.unknown', blob: new Blob(['x'], { type: 'text/x-odd' }) },
]

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('sharing', () => {
  it('is off where the browser has no share sheet', () => {
    vi.stubGlobal('navigator', {})
    expect(canShareFiles(files)).toBe(false)
  })

  it('asks the browser, giving each file its MIME type', () => {
    const canShare = vi.fn((_data: ShareData) => true)
    vi.stubGlobal('navigator', { share: vi.fn(), canShare })
    expect(canShareFiles(files)).toBe(true)
    expect(canShare.mock.calls[0]![0].files!.map((f) => [f.name, f.type])).toEqual([
      ['a.JPG', 'image/jpeg'],
      ['b.unknown', 'text/x-odd'],
    ])
    expect(canShareFiles([])).toBe(false)
  })

  it('tells apart shared, closed and refused', async () => {
    const share = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new DOMException('', 'AbortError'))
      .mockRejectedValueOnce(new DOMException('', 'NotAllowedError'))
    vi.stubGlobal('navigator', { share })
    const result = shareFiles(files)
    // Called within the tap, before anything is awaited.
    expect(share).toHaveBeenCalledTimes(1)
    expect(await result).toBe('shared')
    expect(await shareFiles(files)).toBe('cancelled')
    expect(await shareFiles(files)).toBe('failed')
  })
})

it('downloads under the given name and keeps the URL until it has been read', () => {
  vi.useFakeTimers()
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  const clicked: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(`${this.download} ${this.href} ${this.isConnected}`)
  })
  saveFile(files[0]!)
  expect(clicked).toEqual(['a.JPG blob:x true'])
  expect(document.querySelector('a')).toBeNull()
  vi.advanceTimersByTime(1000)
  expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
})
