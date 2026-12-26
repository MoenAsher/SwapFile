import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { countPictures } from '../../src/engines/image/heic'

const bytes = (...parts: (string | number[])[]) =>
  parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p))
const u16 = (n: number) => [n >> 8, n & 0xff]
const u32 = (n: number) => [0, 0, n >> 8, n & 0xff]
const box = (type: string, ...body: number[][]) => {
  const content = body.flat()
  return [...u32(content.length + 8), ...bytes(type), ...content]
}
const full = (type: string, ...body: number[][]) => box(type, [0, 0, 0, 0], ...body)
const item = (id: number, type: string, hidden = false) =>
  box('infe', [2, 0, 0, hidden ? 1 : 0], u16(id), u16(0), bytes(type, [0]))
const ref = (type: string, from: number, ...to: number[]) =>
  box(type, u16(from), u16(to.length), to.flatMap(u16))

function heif(items: number[][], refs: number[][] = []) {
  return new Uint8Array([
    ...box('ftyp', bytes('heic', u32(0))),
    ...full(
      'meta',
      full('pitm', u16(1)),
      full('iinf', u16(items.length), ...items),
      full('iref', ...refs),
    ),
  ])
}

describe('countPictures', () => {
  it('finds one picture in the fixture', () => {
    expect(countPictures(new Uint8Array(readFileSync('tests/fixtures/photo.heic')))).toBe(1)
  })

  it('counts separate pictures', () => {
    expect(countPictures(heif([item(1, 'hvc1'), item(2, 'hvc1'), item(3, 'Exif')]))).toBe(2)
  })

  it('does not count grid tiles, thumbnails or depth maps', () => {
    const file = heif(
      [item(1, 'grid'), item(2, 'hvc1'), item(3, 'hvc1'), item(4, 'hvc1'), item(5, 'hvc1')],
      [ref('dimg', 1, 2, 3), ref('thmb', 4, 1), ref('auxl', 5, 1)],
    )
    expect(countPictures(file)).toBe(1)
  })

  it('does not count hidden items or the gain map of an HDR photo', () => {
    const file = heif(
      [item(1, 'hvc1'), item(2, 'hvc1'), item(3, 'tmap'), item(4, 'hvc1', true)],
      [ref('dimg', 3, 1, 2)],
    )
    expect(countPictures(file)).toBe(1)
  })

  it('treats a file it cannot parse as one picture', () => {
    expect(countPictures(new Uint8Array([1, 2, 3]))).toBe(1)
    expect(countPictures(heif([item(1, 'hvc1')]).slice(0, 40))).toBe(1)
  })
})
