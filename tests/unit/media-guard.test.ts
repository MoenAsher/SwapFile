// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { DEFAULT_VIDEO_SETTINGS, type ProbeResult } from '../../src/engines/ffmpeg/types'
import type { UseMemoryGuard } from '../../src/features/media/contracts'
import { useMemoryGuard } from '../../src/features/media/useMemoryGuard'
import type { Job } from '../../src/queue/types'

const PROBE: ProbeResult = {
  container: 'mpegts',
  duration: 3,
  video: { index: 0, codec: 'h264', width: 1920, height: 1080, fps: 25, interlaced: false },
  audio: null,
}

function job(name: string, size: number, probe?: ProbeResult): Job {
  const file = new File([], name)
  Object.defineProperty(file, 'size', { value: size })
  return {
    id: name,
    tool: 'video',
    file,
    kind: 'video',
    format: 'mts',
    probe,
    status: 'waiting',
    progress: 0,
  }
}

let guard: ReturnType<UseMemoryGuard>
let unmount: () => void

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})

beforeEach(() => {
  const host = document.body.appendChild(document.createElement('div'))
  function Page() {
    guard = useMemoryGuard()
    return guard.dialog
  }
  const root = createRoot(host)
  act(() => root.render(createElement(Page)))
  unmount = () => {
    act(() => root.unmount())
    host.remove()
  }
})
afterEach(() => unmount())

const dialog = () => document.querySelector('dialog')!
const press = (label: string) =>
  act(() => [...document.querySelectorAll('button')].find((b) => b.textContent === label)!.click())
const ask = (...jobs: Job[]) => {
  let answer!: Promise<boolean>
  act(() => {
    answer = guard.confirm(jobs, () => DEFAULT_VIDEO_SETTINGS)
  })
  return answer
}

it('says yes at once when everything fits', async () => {
  expect(await ask(job('a.mts', 500e6, PROBE))).toBe(true)
  expect(dialog().open).toBe(false)
})

it('counts an unknown file only by its own size', async () => {
  expect(await ask(job('a.mts', 1.9e9))).toBe(true)
  void ask(job('b.mts', 2.1e9))
  expect(dialog().open).toBe(true)
})

it('counts the output of a probed file as well', () => {
  void ask(job('a.mts', 1.2e9, PROBE))
  expect(dialog().textContent).toContain('This 1.2 GB clip may be too large for this browser.')
  expect(dialog().textContent).not.toContain('The largest')
})

it('names the largest of several, in one dialog', () => {
  void ask(job('a.mts', 3e9), job('big.mts', 4e9), job('small.mts', 1e6))
  expect(document.querySelectorAll('dialog')).toHaveLength(1)
  expect(dialog().textContent).toContain('This 4.0 GB clip')
  expect(dialog().textContent).toContain('The largest is big.mts.')
})

it('goes on after Try anyway', async () => {
  const answer = ask(job('a.mts', 3e9))
  press('Try anyway')
  expect(await answer).toBe(true)
  expect(dialog().open).toBe(false)
})

it('stops after Cancel', async () => {
  const answer = ask(job('a.mts', 3e9))
  press('Cancel')
  expect(await answer).toBe(false)
})

it('stops after Escape', async () => {
  const answer = ask(job('a.mts', 3e9))
  act(() => void dialog().dispatchEvent(new Event('cancel', { cancelable: true })))
  expect(await answer).toBe(false)
  expect(dialog().open).toBe(false)
})
