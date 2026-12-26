import { describe, expect, it } from 'vitest'
import { runToast } from '../../src/lib/messages'

describe('runToast', () => {
  it('says how many files are ready', () => {
    expect(runToast({ done: 6, failed: 0, cancelled: 0 })).toEqual({
      tone: 'info',
      title: 'Conversion complete',
      body: '6 files ready.',
    })
  })

  it('counts the failures', () => {
    expect(runToast({ done: 1, failed: 2, cancelled: 0 })).toMatchObject({
      tone: 'error',
      body: "2 files couldn't be converted. 1 file ready.",
    })
    expect(runToast({ done: 0, failed: 1, cancelled: 0 })).toMatchObject({
      title: 'Conversion failed',
      body: "1 file couldn't be converted.",
    })
  })

  it('stays quiet when nothing finished', () => {
    expect(runToast({ done: 0, failed: 0, cancelled: 3 })).toBeNull()
  })
})
