import { expect, it } from 'vitest'
import { zipFiles } from '../../src/lib/zip'

/** Reads a stored (uncompressed) archive through its central directory. */
async function unzip(zip: Blob) {
  const bytes = new Uint8Array(await zip.arrayBuffer())
  const view = new DataView(bytes.buffer)
  const end = bytes.length - 22
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const entries: [string, number[]][] = []
  for (let i = 0; i < count; i++) {
    expect(view.getUint16(at + 10, true)).toBe(0)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength))
    const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    entries.push([name, [...bytes.subarray(data, data + size)]])
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return entries
}

it('packs files under their names with their bytes intact', async () => {
  const zip = await zipFiles([
    { name: 'a.jpg', blob: new Blob([new Uint8Array([0, 255, 7])]) },
    { name: 'a (2).jpg', blob: new Blob(['hi']) },
    { name: 'café.png', blob: new Blob([]) },
  ])
  expect(zip.type).toBe('application/zip')
  expect(await unzip(zip)).toEqual([
    ['a.jpg', [0, 255, 7]],
    ['a (2).jpg', [104, 105]],
    ['café.png', []],
  ])
})
