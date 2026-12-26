import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useQueue } from '../../src/queue/store'

const q = () => useQueue.getState()
const f = (name: string) => new File(['x'], name)

beforeEach(() => useQueue.setState({ jobs: [] }))

describe('queue store', () => {
  it('adds supported files in order and names the ones it refused', async () => {
    const result = await q().addFiles('video', [f('b.mts'), f('notes.txt'), f('a.mp4'), f('p.jpg')])
    expect(result).toEqual({ added: 2, rejected: ['notes.txt', 'p.jpg'] })
    expect(q().jobs.map((j) => j.file.name)).toEqual(['b.mts', 'a.mp4'])
    expect(q().jobs[0]).toMatchObject({ status: 'waiting', progress: 0, tool: 'video' })
  })

  it('takes videos in the audio tool, for extracting sound', async () => {
    expect((await q().addFiles('audio', [f('a.mts'), f('b.mp3')])).added).toBe(2)
  })

  it('hands hub PDFs to the PDF tool that opens, but not to one that needs images', async () => {
    await q().addFiles('pdf', [f('a.pdf')])
    q().claimFromHub('pdf/from-images')
    expect(q().jobs[0]?.tool).toBe('pdf')
    q().claimFromHub('pdf/merge')
    expect(q().jobs[0]?.tool).toBe('pdf/merge')
  })

  it('revokes output URLs on remove, replace and clear, and only for that tool', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    await q().addFiles('video', [f('a.mp4'), f('b.mp4'), f('c.mp4')])
    await q().addFiles('pictures', [f('d.jpg')])
    for (const j of q().jobs)
      q().updateJob(j.id, { output: { blob: new Blob(), name: 'x', url: `blob:${j.file.name}` } })
    const [a, b] = q().jobs
    q().removeJob(a!.id)
    q().updateJob(b!.id, { status: 'waiting', output: undefined })
    q().clearTool('video')
    expect(revoke.mock.calls.flat()).toEqual(['blob:a.mp4', 'blob:b.mp4', 'blob:c.mp4'])
    expect(q().jobs.map((j) => j.file.name)).toEqual(['d.jpg'])
    revoke.mockRestore()
  })
})
