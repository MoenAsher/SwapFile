// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { warnOnUnload } from '../../src/lib/unload'

const leave = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

it('warns only until released', () => {
  const release = warnOnUnload()
  expect(leave()).toBe(true)
  release()
  expect(leave()).toBe(false)
})
