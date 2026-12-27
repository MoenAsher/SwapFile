// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { clearTask, startTask, useTasks } from '../../src/features/pdf/task'
import { claimWaiting, makeRoom } from '../../src/features/pdf/waiting'
import { useQueue } from '../../src/queue/store'
import type { ToolId } from '../../src/queue/types'

const add = (tool: ToolId, ...names: string[]) =>
  useQueue.getState().addDetected(
    tool,
    names.map((name) => ({
      file: new File([], name),
      detected: { kind: 'pdf', format: 'pdf' } as const,
    })),
  )
const names = (tool: ToolId) =>
  useQueue
    .getState()
    .jobs.filter((j) => j.tool === tool)
    .map((j) => j.file.name)
const finish = (tool: 'pdf/merge' | 'pdf/split') =>
  startTask(tool, async () => ({ outputs: [{ name: 'a.pdf', blob: new Blob() }] }))

beforeEach(() => {
  clearTask('pdf/merge')
  clearTask('pdf/split')
  useQueue.setState({ jobs: [] })
})

it('hands all waiting PDFs over and drops the result that no longer fits', async () => {
  add('pdf/merge', 'a', 'b')
  await finish('pdf/merge')
  claimWaiting('pdf/merge')
  expect(useTasks.getState()['pdf/merge']?.status).toBe('done')
  add('pdf', 'c', 'd')
  claimWaiting('pdf/merge')
  expect(names('pdf/merge')).toEqual(['a', 'b', 'c', 'd'])
  expect(useTasks.getState()['pdf/merge']).toBeUndefined()
})

it('leaves them waiting while the tool is busy', async () => {
  let stop!: () => void
  const done = startTask('pdf/merge', async () => {
    await new Promise<void>((resolve) => (stop = resolve))
    return { outputs: [] }
  })
  add('pdf', 'c')
  claimWaiting('pdf/merge')
  expect([names('pdf'), names('pdf/merge')]).toEqual([['c'], []])
  stop()
  await done
})

it('gives a tool for one PDF only the first, and replaces its file only when picked', async () => {
  add('pdf', 'a', 'b', 'c')
  makeRoom('pdf/split')
  claimWaiting('pdf/split')
  await finish('pdf/split')
  // Coming back to the page.
  claimWaiting('pdf/split')
  expect([names('pdf/split'), names('pdf')]).toEqual([['a'], ['b', 'c']])
  expect(useTasks.getState()['pdf/split']?.status).toBe('done')
  // Picking it in the hub.
  makeRoom('pdf/split')
  claimWaiting('pdf/split')
  expect([names('pdf/split'), names('pdf')]).toEqual([['b'], ['c']])
  expect(useTasks.getState()['pdf/split']).toBeUndefined()
})
