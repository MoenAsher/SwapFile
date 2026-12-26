import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { detectFile } from '../../src/lib/detect'

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const file = (bytes: number[], name: string, type = '') =>
  new File([new Uint8Array(bytes)], name, { type })
const ftyp = (major: string, ...compatible: string[]) => [
  0,
  0,
  0,
  16 + compatible.length * 4,
  ...ascii('ftyp' + major),
  0,
  0,
  0,
  0,
  ...ascii(compatible.join('')),
]
const packets = (offset: number, size: number) => {
  const b = new Array<number>(size * 3).fill(0)
  for (let i = offset; i < b.length; i += size) b[i] = 0x47
  return b
}

describe('detectFile', () => {
  it.each([
    ['192-byte camera packets', packets(4, 192), 'clip', 'video', 'mts'],
    ['192-byte packets named m2ts', packets(4, 192), 'clip.m2ts', 'video', 'm2ts'],
    ['188-byte packets', packets(0, 188), 'clip.mts', 'video', 'mts'],
    ['HEIC renamed to jpg', ftyp('heic', 'mif1', 'heic'), 'IMG_1.jpg', 'image', 'heic'],
    ['HEIC with a generic major brand', ftyp('mif1', 'heic'), 'IMG_1.jpg', 'image', 'heic'],
    ['AVIF with a generic major brand', ftyp('mif1', 'avif'), 'a.bin', 'image', 'avif'],
    ['MOV', ftyp('qt  '), 'a.mov', 'video', 'mov'],
    ['MP4', ftyp('isom', 'avc1'), 'a.mp4', 'video', 'mp4'],
    ['M4A', ftyp('M4A '), 'a.m4a', 'audio', 'm4a'],
    ['PNG', [0x89, 0x50, 0x4e, 0x47], 'a', 'image', 'png'],
    ['JPEG', [0xff, 0xd8, 0xff, 0xe0], 'a', 'image', 'jpg'],
    ['WebP', ascii('RIFF0000WEBP'), 'a', 'image', 'webp'],
    ['WAV', ascii('RIFF0000WAVE'), 'a', 'audio', 'wav'],
    ['AVI', ascii('RIFF0000AVI '), 'a', 'video', 'avi'],
    ['MP3 frame', [0xff, 0xfb, 0x90, 0], 'a', 'audio', 'mp3'],
    ['AAC (ADTS)', [0xff, 0xf1, 0x50, 0], 'a', 'audio', 'aac'],
    ['PDF with leading junk', ascii('\n\n%PDF-1.7'), 'a', 'pdf', 'pdf'],
    ['SVG', ascii('<?xml version="1.0"?><svg xmlns="x">'), 'a', 'image', 'svg'],
  ])('%s', async (_label, bytes, name, kind, format) => {
    expect(await detectFile(file(bytes, name))).toEqual({ kind, format })
  })

  it.each(['sample.mts', 'sample-188.mts'])('recognises %s without its name', async (name) => {
    const bytes = new Uint8Array(readFileSync(`tests/fixtures/${name}`))
    expect(await detectFile(new File([bytes], 'upload'))).toEqual({ kind: 'video', format: 'mts' })
  })

  it('falls back to the extension, then the MIME type', async () => {
    expect(await detectFile(file([1, 2, 3], 'broken.MTS'))).toEqual({
      kind: 'video',
      format: 'mts',
    })
    expect(await detectFile(file([1, 2, 3], 'upload', 'video/quicktime'))).toEqual({
      kind: 'video',
      format: 'mov',
    })
  })

  it('reports unsupported files as unknown', async () => {
    expect(await detectFile(file(ascii('PK\x03\x04'), 'letter.docx'))).toEqual({
      kind: 'unknown',
      format: 'docx',
    })
    expect((await detectFile(file([], 'empty'))).kind).toBe('unknown')
  })
})
