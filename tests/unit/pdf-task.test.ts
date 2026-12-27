// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { useToasts } from '../../src/components/toasts'
import type { PdfRunOptions } from '../../src/engines/pdf/types'
import { clearTask, startTask, useTasks, type TaskResult } from '../../src/features/pdf/task'
import { ConversionError } from '../../src/lib/errors'
import { useQueue } from '../../src/queue/store'

const task = () => useTasks.getState()['pdf/merge']
const outputs = [{ name: 'merged.pdf', blob: new Blob(['x']) }]

/** Work that finishes when told to. */
function controlled() {
  let options!: PdfRunOptions
  let finish!: (result: TaskResult) => void
  let fail!: (error: Error) => void
  const done = startTask(
    'pdf/merge',
    (o) =>
      new Promise((resolve, reject) => {
        options = o
        finish = resolve
        fail = reject
      }),
  )
  return { options, finish, fail, done }
}

beforeEach(() => {
  clearTask('pdf/merge')
  useToasts.setState({ toasts: [] })
})

it('reports progress, then the results', async () => {
  const { options, finish, done } = controlled()
  expect(task()).toMatchObject({ status: 'running', progress: null })
  options.onProgress(140)
  expect(task()!.progress).toBe(99)
  finish({ outputs, note: 'A note.' })
  await done
  expect(task()).toMatchObject({ status: 'done', progress: 100, outputs, note: 'A note.' })
  expect(useToasts.getState().toasts[0]).toMatchObject({ body: '1 file ready.' })
})

it('keeps the message and log of a failure', async () => {
  const { fail, done } = controlled()
  fail(new ConversionError('No.', 'the log'))
  await done
  expect(task()).toMatchObject({ status: 'failed', error: { message: 'No.', log: 'the log' } })
})

it('forgets a stopped task, whatever it does afterwards', async () => {
  const first = controlled()
  clearTask('pdf/merge')
  expect(first.options.signal.aborted).toBe(true)
  expect(task()).toBeUndefined()
  const second = controlled()
  first.options.onProgress(50)
  first.finish({ outputs })
  await first.done
  expect(task()).toMatchObject({ status: 'running', progress: null })
  second.finish({ outputs })
  await second.done
  expect(task()!.status).toBe('done')
})

it('runs one task per tool at a time', async () => {
  const { finish, done } = controlled()
  let started = false
  await startTask('pdf/merge', async () => {
    started = true
    return { outputs }
  })
  expect(started).toBe(false)
  finish({ outputs })
  await done
})

it('puts files in a new order and leaves other tools alone', () => {
  const add = (tool: 'pdf/merge' | 'pictures', name: string) =>
    useQueue
      .getState()
      .addDetected(tool, [{ file: new File([], name), detected: { kind: 'pdf', format: 'pdf' } }])
  add('pdf/merge', 'a')
  useQueue.setState((s) => ({
    jobs: [...s.jobs, { ...s.jobs[0]!, id: 'other', tool: 'pictures' }],
  }))
  add('pdf/merge', 'b')
  add('pdf/merge', 'c')
  const [a, , b, c] = useQueue.getState().jobs
  useQueue.getState().reorderJobs('pdf/merge', [c!.id, a!.id])
  expect(useQueue.getState().jobs.map((j) => j.id)).toEqual([c!.id, 'other', a!.id, b!.id])
  useQueue.setState({ jobs: [] })
})
