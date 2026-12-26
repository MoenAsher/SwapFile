import { readFileSync } from 'node:fs'
import piexif from 'piexifjs'
import { describe, expect, it } from 'vitest'
import { cleanJpeg, keptExif } from '../../src/engines/image/metadata'

const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}`))
const latin1 = (b: Uint8Array) => Buffer.from(b).toString('latin1')

describe.each(['photo.jpg', 'photo.heic'])('metadata of %s', (name) => {
  it('keeps date and camera tags, upright, and nothing about the place', async () => {
    const block = await keptExif(fixture(name))
    expect(block).not.toBeNull()
    const kept = piexif.load(latin1(block!))
    expect(kept['0th']?.[piexif.ImageIFD.Make!]).toBe('TestCam')
    expect(kept['0th']?.[piexif.ImageIFD.Model!]).toBe('Model 1')
    expect(kept['0th']?.[piexif.ImageIFD.Orientation!]).toBe(1)
    expect(kept.Exif?.[piexif.ExifIFD.DateTimeOriginal!]).toBe('2026:05:01 10:20:30')
    expect(kept.GPS).toEqual({})
    expect(kept.thumbnail).toBeNull()
  })

  it('had location data to lose', () => {
    const bytes = latin1(fixture(name))
    const original = piexif.load(bytes.slice(bytes.search(/Exif\0\0(II|MM)/)))
    expect(Object.keys(original.GPS ?? {})).not.toHaveLength(0)
  })
})

describe('cleanJpeg', () => {
  const exif = Uint8Array.from(Buffer.from('Exif\0\0x', 'latin1'))
  const jfif = [0xff, 0xe0, 0, 4, 1, 2]
  const canvasExif = [0xff, 0xe1, 0, 4, 3, 4]
  const photoshop = [0xff, 0xed, 0, 4, 5, 6]
  const scan = [0xff, 0xda, 0, 2, 0xff, 0xe1, 0xff, 0xd9]
  const jpeg = new Uint8Array([0xff, 0xd8, ...jfif, ...canvasExif, ...photoshop, ...scan])

  it('drops what the canvas added and leaves the picture alone', () => {
    expect([...cleanJpeg(jpeg, null)]).toEqual([0xff, 0xd8, ...jfif, ...scan])
  })

  it('puts the kept block where the JFIF header was', () => {
    expect([...cleanJpeg(jpeg, exif)]).toEqual([0xff, 0xd8, 0xff, 0xe1, 0, 9, ...exif, ...scan])
  })

  it('leaves out a block too big for a segment', () => {
    expect([...cleanJpeg(jpeg, new Uint8Array(70_000))]).toEqual([0xff, 0xd8, ...jfif, ...scan])
  })
})

describe('files with nothing to keep', () => {
  it('returns null for a picture without Exif', async () => {
    expect(await keptExif(fixture('transparent.png'))).toBeNull()
  })

  it('ignores a bare `Exif` item type', async () => {
    expect(await keptExif(Uint8Array.from(Buffer.from('infeExif\0\0\0\0\x10iref')))).toBeNull()
  })
})
