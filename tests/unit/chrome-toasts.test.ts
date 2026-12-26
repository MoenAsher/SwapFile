import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dismissToast, showToast, useToasts } from '../../src/components/toasts'

const titles = () => useToasts.getState().toasts.map((t) => t.title)

beforeEach(() => {
  vi.useFakeTimers()
  useToasts.setState({ toasts: [] })
})
afterEach(() => vi.useRealTimers())

describe('toasts', () => {
  it('closes an info toast after 4 seconds', () => {
    showToast({ tone: 'info', title: 'Done', body: '6 files ready.' })
    vi.advanceTimersByTime(3999)
    expect(titles()).toEqual(['Done'])
    vi.advanceTimersByTime(1)
    expect(titles()).toEqual([])
  })

  it('keeps an error until it is dismissed', () => {
    showToast({ tone: 'error', title: 'Failed', body: 'This file could not be read.' })
    vi.advanceTimersByTime(60_000)
    expect(titles()).toEqual(['Failed'])
    dismissToast(useToasts.getState().toasts[0]!.id)
    expect(titles()).toEqual([])
  })
})
