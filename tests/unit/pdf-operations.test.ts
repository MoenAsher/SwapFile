import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { getDocument, OPS, Util } from 'pdfjs-dist/legacy/build/pdf.mjs'
import piexif from 'piexifjs'
import { describe, expect, it, vi } from 'vitest'
import { pngOrientation, readJpeg } from '../../src/engines/pdf/operations/picture'
import {
  run,
  type Args,
  type Operation,
  type Tools,
  type Value,
} from '../../src/engines/pdf/operations/run'
import { unsupportedCharacters } from '../../src/engines/pdf/operations/text'
import {
  ALREADY_SMALL,
  DEFAULT_PAGE_NUMBERS,
  DEFAULT_WATERMARK,
  ENCRYPTED,
  type FromImagesSettings,
  type NumberPosition,
  type WatermarkSettings,
} from '../../src/engines/pdf/types'
import { UNREADABLE } from '../../src/lib/errors'

const bytesOf = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}`))
const fixture = (name: string) => new File([bytesOf(name)], name)
const damaged = new File(['%PDF-1.7\nnothing else here'], 'damaged.pdf')

const noConversion: Tools['convert'] = async () => {
  throw new Error('Nothing to convert here.')
}

async function perform<K extends Operation>(
  operation: K,
  args: Args<K>,
  convert: Tools['convert'] = noConversion,
): Promise<Value<K>> {
  const percents: number[] = []
  const reply = await run(operation, args, { onProgress: (p) => percents.push(p), convert })
  expect(percents).toEqual([...percents].sort((a, b) => a - b))
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}

async function withPdf<T>(
  blob: Blob,
  read: (pdf: Awaited<ReturnType<typeof getDocument>['promise']>) => Promise<T>,
): Promise<T> {
  const task = getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/',
    verbosity: 0,
  })
  try {
    return await read(await task.promise)
  } finally {
    await task.destroy()
  }
}

/** Each run of text, where it starts and which way it reads, as seen on screen (y down). */
const textsOf = (blob: Blob) =>
  withPdf(blob, async (pdf) => {
    const pages = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const viewport = page.getViewport({ scale: 1 })
      const { items } = await page.getTextContent()
      const runs = items.flatMap((item) => {
        if (!('str' in item) || !item.str.trim()) return []
        const [a, b, , , x, y] = Util.transform(viewport.transform, item.transform)
        const length = Math.hypot(a!, b!)
        const [dx, dy] = [a! / length, b! / length]
        return [{ str: item.str, x: x!, y: y!, dx, dy, width: item.width }]
      })
      pages.push({ runs, width: viewport.width, height: viewport.height })
    }
    return pages
  })

const wordsOf = async (blob: Blob) =>
  (await textsOf(blob)).map((page) => page.runs.map((r) => r.str).join(' '))

/** The text of each page, plus what is typed into any field still on it. */
const shownOn = (blob: Blob) =>
  withPdf(blob, async (pdf) => {
    const pages = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const { items } = await page.getTextContent()
      const values = (await page.getAnnotations())
        .filter((a) => a.hasAppearance)
        .map((a) => a.fieldValue)
      pages.push([...items.map((i) => ('str' in i ? i.str : '')), ...values].join(' '))
    }
    return pages
  })

const load = async (blob: Blob) => PDFDocument.load(await blob.arrayBuffer())
const sizesOf = async (blob: Blob) =>
  (await load(blob))
    .getPages()
    .map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight()), p.getRotation().angle])
const latin1 = async (blob: Blob) => Buffer.from(await blob.arrayBuffer()).toString('latin1')

describe('refusals', () => {
  const calls: [string, (file: File) => ReturnType<typeof perform>][] = [
    ['pageCount', (f) => perform('pageCount', [f])],
    ['split', (f) => perform('split', [f, { by: 'every', pages: 1 }])],
    ['organize', (f) => perform('organize', [f, [{ page: 1, turn: 0 }]])],
    ['addPageNumbers', (f) => perform('addPageNumbers', [f, DEFAULT_PAGE_NUMBERS])],
    ['watermark', (f) => perform('watermark', [f, DEFAULT_WATERMARK])],
    ['compressLight', (f) => perform('compressLight', [f])],
  ]

  it.each(calls)('%s refuses any encryption and damaged files', async (_name, call) => {
    await expect(call(fixture('encrypted.pdf'))).rejects.toThrow(ENCRYPTED)
    await expect(call(fixture('restricted.pdf'))).rejects.toThrow(ENCRYPTED)
    await expect(call(damaged)).rejects.toThrow(UNREADABLE)
  })

  it('says which file when merging', async () => {
    for (const [file, message] of [
      [fixture('restricted.pdf'), `restricted.pdf: ${ENCRYPTED}`],
      [damaged, `damaged.pdf: ${UNREADABLE}`],
    ] as const)
      await expect(perform('merge', [[fixture('alpha.pdf'), file]])).rejects.toThrow(message)
  })
})

describe('merge', () => {
  it('keeps the order given, and the page sizes', async () => {
    const { blob } = await perform('merge', [[fixture('beta.pdf'), fixture('alpha.pdf')]])
    expect(await wordsOf(blob)).toEqual([
      'Beta page 1',
      'Beta page 2',
      'Beta page 3',
      'Alpha page 1',
      'Alpha page 2',
    ])
    expect((await sizesOf(blob)).map(([w]) => w)).toEqual([612, 612, 612, 595, 595])
    expect(blob.type).toBe('application/pdf')
  })
})

describe('split', () => {
  it('makes a file per range, labelled', async () => {
    const parts = await perform('split', [
      fixture('beta.pdf'),
      {
        by: 'ranges',
        ranges: [
          [2, 3],
          [1, 1],
        ],
      },
    ])
    expect(parts.map((p) => p.label)).toEqual(['2-3', '1'])
    expect(await wordsOf(parts[0]!.blob)).toEqual(['Beta page 2', 'Beta page 3'])
    expect(await wordsOf(parts[1]!.blob)).toEqual(['Beta page 1'])
  })

  it('makes a file every N pages, the last one with what is left', async () => {
    const parts = await perform('split', [fixture('fifty.pdf'), { by: 'every', pages: 20 }])
    expect(parts.map((p) => p.label)).toEqual(['1-20', '21-40', '41-50'])
    expect(await wordsOf(parts[2]!.blob)).toContain('Fifty page 50')
  })

  it('does not carry along a page that another one links to', async () => {
    const doc = await PDFDocument.create()
    const [first, second] = [doc.addPage(), doc.addPage()]
    const link = (entries: object) =>
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [0, 0, 9, 9],
          P: first.ref,
          ...entries,
        }),
      )
    first.node.set(
      PDFName.of('Annots'),
      doc.context.obj([
        link({ Dest: [second.ref, 'Fit'] }),
        link({ A: { S: 'GoTo', D: [second.ref, 'Fit'] } }),
        link({ A: { S: 'URI', URI: PDFString.of('https://example.com') } }),
      ]),
    )
    const file = new File([(await doc.save()) as Uint8Array<ArrayBuffer>], 'linked.pdf')
    const [part] = await perform('split', [file, { by: 'ranges', ranges: [[1, 1]] }])
    const out = await load(part!.blob)
    const pages = out.context
      .enumerateIndirectObjects()
      .filter(([, object]) => object.constructor.name === 'PDFPageLeaf')
    expect(pages).toHaveLength(1)
    expect(out.getPage(0).node.Annots()!.size()).toBe(3)
  })
})

describe('organize', () => {
  it('follows the plan, adding each turn to the page’s own', async () => {
    const { blob } = await perform('organize', [
      fixture('awkward.pdf'),
      [
        { page: 3, turn: 90 },
        { page: 1, turn: 270 },
        { page: 1, turn: 90 },
      ],
    ])
    expect(await wordsOf(blob)).toEqual(['Wide page 3', 'Turned page 1', 'Turned page 1'])
    expect((await sizesOf(blob)).map(([, , turn]) => turn)).toEqual([90, 0, 180])
  })

  it('needs at least one page', async () => {
    await expect(perform('organize', [fixture('alpha.pdf'), []])).rejects.toThrow(
      'Keep at least one page.',
    )
  })
})

describe('a filled-in form', () => {
  const form = () => fixture('form.pdf')

  it('still shows its value after every operation', async () => {
    const [part] = await perform('split', [form(), { by: 'every', pages: 1 }])
    const results = [
      (await perform('merge', [[form(), form()]])).blob,
      part!.blob,
      (await perform('organize', [form(), [{ page: 1, turn: 90 }]])).blob,
      (await perform('addPageNumbers', [form(), DEFAULT_PAGE_NUMBERS])).blob,
      (await perform('watermark', [form(), { ...DEFAULT_WATERMARK, text: 'DRAFT' }])).blob,
      (await perform('compressLight', [form()])).blob,
    ]
    for (const blob of results)
      for (const page of await shownOn(blob)) expect(page).toContain('Filled in')
  })

  it('does not reveal a hidden field', async () => {
    const doc = await load(form())
    doc.getForm().getTextField('name').acroField.getWidgets()[0]!.setFlagTo(2, true)
    const file = new File([(await doc.save()) as Uint8Array<ArrayBuffer>], 'hidden.pdf')
    const { blob } = await perform('organize', [file, [{ page: 1, turn: 0 }]])
    expect((await shownOn(blob))[0]).not.toContain('Filled in')
  })
})

/** Where the picture on the first page is drawn, in points from the bottom left. */
const pictureOn = (blob: Blob) =>
  withPdf(blob, async (pdf) => {
    const page = await pdf.getPage(1)
    const { fnArray, argsArray } = await page.getOperatorList()
    let matrix = [1, 0, 0, 1, 0, 0]
    const saved: number[][] = []
    for (const [i, op] of fnArray.entries()) {
      if (op === OPS.save) saved.push(matrix)
      if (op === OPS.restore) matrix = saved.pop()!
      if (op === OPS.transform) matrix = Util.transform(matrix, argsArray[i])
      if (op === OPS.paintImageXObject) {
        const [width, , , height, x, y] = matrix
        const [, , pageWidth, pageHeight] = page.view
        return { x: x!, y: y!, width: width!, height: height!, page: [pageWidth!, pageHeight!] }
      }
    }
    throw new Error('No picture on the page.')
  })

/** photo.jpg without its tags: 80x60, lying on its side and saying nothing about it. */
const plainJpeg = () => readJpeg(bytesOf('photo.jpg')).bare

function taggedJpeg(): File {
  const exif = piexif.dump({
    '0th': { [piexif.ImageIFD.Make!]: 'TestCam', [piexif.ImageIFD.Orientation!]: 1 },
    GPS: { [piexif.GPSIFD.GPSLatitudeRef!]: 'N' },
  })
  const tagged = piexif.insert(exif, Buffer.from(plainJpeg()).toString('latin1'))
  // A comment, and something appended after the picture, as motion photos have.
  const comment = '\xff\xfe\x00\x0cGPS secret'
  const whole = tagged.slice(0, 2) + comment + tagged.slice(2) + 'ftyp GPS trailer'
  return new File([Buffer.from(whole, 'latin1')], 'tagged.jpg')
}

/** An RGBA picture: 2x1, the right pixel transparent. */
function seeThrough(): Uint8Array<ArrayBuffer> {
  const chunk = (type: string, data: number[] | Buffer) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length)
    out.write(type, 4, 'latin1')
    Buffer.from(data).copy(out, 8)
    return out
  }
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', [0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0]),
      chunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 0, 255, 0, 255, 0, 0]))),
      chunk('IEND', []),
    ]),
  )
}

describe('images to PDF', () => {
  const fit: FromImagesSettings = { size: 'fit', margin: 'none' }
  const jpg = () => new File([plainJpeg()], 'a.jpg')

  it('makes each page the size of its picture at 96 pixels to the inch', async () => {
    const { blob } = await perform('fromImages', [[jpg()], fit])
    expect(await sizesOf(blob)).toEqual([[60, 45, 0]])
    const margin = await perform('fromImages', [[jpg()], { size: 'fit', margin: 'small' }])
    expect(await sizesOf(margin.blob)).toEqual([[96, 81, 0]])
    expect(await pictureOn(margin.blob)).toMatchObject({ x: 18, y: 18, width: 60, height: 45 })
  })

  it.each([
    ['a4', [595.28, 841.89]],
    ['letter', [612, 792]],
  ] as const)('turns %s to suit the picture and centres it undistorted', async (size, paper) => {
    const { blob } = await perform('fromImages', [[jpg()], { size, margin: 'small' }])
    const drawn = await pictureOn(blob)
    expect(drawn.page[0]).toBeCloseTo(paper[1])
    expect(drawn.page[1]).toBeCloseTo(paper[0])
    expect(drawn.width / drawn.height).toBeCloseTo(80 / 60)
    expect(drawn.x).toBeCloseTo((drawn.page[0]! - drawn.width) / 2)
    expect(drawn.y).toBeCloseTo((drawn.page[1]! - drawn.height) / 2)
    // As large as the margin allows.
    expect(Math.min(drawn.x, drawn.y)).toBeCloseTo(18)
  })

  it('puts an upright JPG in as it is, without anything it says about itself', async () => {
    const convert = vi.fn(noConversion)
    const { blob } = await perform('fromImages', [[taggedJpeg()], fit], convert)
    expect(convert).not.toHaveBeenCalled()
    const out = await latin1(blob)
    for (const secret of ['Exif', 'GPS', 'TestCam', 'trailer']) expect(out).not.toContain(secret)
    expect(out).toContain(Buffer.from(plainJpeg()).toString('latin1'))
  })

  it('keeps the transparency of a PNG', async () => {
    const convert = vi.fn(noConversion)
    const file = new File([seeThrough()], 'clear.png')
    const { blob } = await perform('fromImages', [[file], fit], convert)
    expect(convert).not.toHaveBeenCalled()
    const masked = (await load(blob)).context
      .enumerateIndirectObjects()
      .some(([, object]) => String(object).includes('/SMask'))
    expect(masked).toBe(true)
  })

  it('has everything else converted first, one page each in order', async () => {
    const convert = vi.fn<Tools['convert']>(async () => ({
      ok: true,
      blob: new Blob([plainJpeg()]),
    }))
    const files = [jpg(), fixture('photo.jpg'), fixture('photo.heic')]
    const { blob } = await perform('fromImages', [files, fit], convert)
    expect(convert.mock.calls).toEqual([
      [1, 'jpg'],
      [2, 'jpg'],
    ])
    expect((await load(blob)).getPageCount()).toBe(3)
  })

  it('says which picture failed', async () => {
    const convert: Tools['convert'] = async () => ({ ok: false, message: UNREADABLE, log: 'x' })
    await expect(
      perform('fromImages', [[jpg(), fixture('photo.heic')], fit], convert),
    ).rejects.toThrow(`photo.heic: ${UNREADABLE}`)
    const broken = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'broken.jpg')
    await expect(perform('fromImages', [[broken], fit])).rejects.toThrow(
      `broken.jpg: ${UNREADABLE}`,
    )
  })

  it('reads orientation', () => {
    expect(readJpeg(bytesOf('photo.jpg'))).toMatchObject({ orientation: 6, components: 3 })
    expect(readJpeg(plainJpeg()).orientation).toBe(1)
    expect(pngOrientation(bytesOf('transparent.png'))).toBe(1)
    const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0]
    const head = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, tiff.length, 101, 88, 73, 102]
    expect(pngOrientation(new Uint8Array([...head, ...tiff, 0, 0, 0, 0]))).toBe(6)
  })
})

/** The page as the reader sees it, turned and cropped pages included. */
const SHOWN = [
  [841.89, 595.28],
  [400, 400],
  [841.89, 595.28],
] as const

describe('page numbers', () => {
  const positions: NumberPosition[] = [
    'top-left',
    'top-center',
    'top-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
  ]

  it.each(positions)('sit upright at the %s of every kind of page', async (position) => {
    const { blob } = await perform('addPageNumbers', [
      fixture('awkward.pdf'),
      { position, start: 7, fontSize: 12 },
    ])
    const [edge, side] = position.split('-')
    for (const [i, page] of (await textsOf(blob)).entries()) {
      const [width, height] = SHOWN[i]!
      expect([page.width, page.height].map(Math.round)).toEqual([width, height].map(Math.round))
      const number = page.runs.find((r) => r.str === String(7 + i))!
      expect([number.dx, number.dy]).toEqual([expect.closeTo(1), expect.closeTo(0)])
      const margin = Math.min(28, Math.min(width, height) * 0.05)
      const x = {
        left: margin,
        center: (width - number.width) / 2,
        right: width - margin - number.width,
      }[side!]!
      expect(number.x).toBeCloseTo(x, 0)
      if (edge === 'bottom') expect(number.y).toBeCloseTo(height - margin, 0)
      else {
        expect(number.y).toBeGreaterThan(margin)
        expect(number.y).toBeLessThan(margin + 12)
      }
    }
  })
})

describe('watermark', () => {
  const mark = (settings: Partial<WatermarkSettings>, file = fixture('awkward.pdf')) =>
    perform('watermark', [file, { ...DEFAULT_WATERMARK, text: 'DRAFT', ...settings }])

  it.each([0, 45, -90])('is centred on the visible page at %i degrees', async (rotation) => {
    const { blob } = await mark({ rotation })
    const angle = (rotation * Math.PI) / 180
    for (const page of await textsOf(blob)) {
      const run = page.runs.find((r) => r.str === 'DRAFT')!
      // Screen y runs downwards, so anticlockwise text climbs with a negative y.
      expect([run.dx, run.dy]).toEqual([
        expect.closeTo(Math.cos(angle)),
        expect.closeTo(-Math.sin(angle)),
      ])
      const up = (48 * 0.718) / 2
      expect(run.x + run.dx * (run.width / 2) + run.dy * up).toBeCloseTo(page.width / 2, 0)
      expect(run.y + run.dy * (run.width / 2) - run.dx * up).toBeCloseTo(page.height / 2, 0)
    }
  })

  it('shrinks to fit the page', async () => {
    const { blob } = await mark({ text: 'A very long watermark indeed', fontSize: 400 })
    for (const page of await textsOf(blob)) {
      const run = page.runs.find((r) => r.str.startsWith('A very'))!
      for (const along of [0, run.width]) {
        expect(run.x + run.dx * along).toBeGreaterThan(0)
        expect(run.x + run.dx * along).toBeLessThan(page.width)
        expect(run.y + run.dy * along).toBeGreaterThan(0)
        expect(run.y + run.dy * along).toBeLessThan(page.height)
      }
    }
  })

  it('marks only the pages asked for', async () => {
    const { blob } = await mark({ text: 'Café – “no”', ranges: [[2, 2]] }, fixture('beta.pdf'))
    expect((await wordsOf(blob)).map((words) => words.includes('Café'))).toEqual([
      false,
      true,
      false,
    ])
  })

  it('names the characters it cannot draw', async () => {
    await expect(mark({ text: 'ok 你好 你 Ω' })).rejects.toThrow(
      "These characters can't be used in a watermark: 你 好 Ω",
    )
  })

  it('knows exactly what Helvetica can draw', async () => {
    const doc = await PDFDocument.create()
    const drawable = new Set((await doc.embedFont(StandardFonts.Helvetica)).getCharacterSet())
    for (let code = 32; code < 0x2200; code++) {
      const character = String.fromCodePoint(code)
      if (character.normalize('NFC') !== character) continue
      expect([code, unsupportedCharacters(character).length === 0]).toEqual([
        code,
        drawable.has(code),
      ])
    }
    expect(unsupportedCharacters('e\u0301\n')).toEqual([])
  })
})

describe('compress light', () => {
  const fixtures = ['alpha', 'beta', 'fifty', 'awkward', 'form', 'scan', 'chinese']

  it.each(fixtures)('never makes %s.pdf bigger', async (name) => {
    const file = fixture(`${name}.pdf`)
    const { blob, note } = await perform('compressLight', [file])
    if (blob.size < file.size) expect(note).toBeUndefined()
    else {
      expect(note).toBe(ALREADY_SMALL)
      expect(Buffer.from(await blob.arrayBuffer())).toEqual(Buffer.from(bytesOf(file.name)))
    }
    expect(await wordsOf(blob)).toEqual(await wordsOf(file))
  })

  it('drops what nothing refers to', async () => {
    const doc = await load(fixture('alpha.pdf'))
    doc.context.register(doc.context.stream('unused '.repeat(5000)))
    const file = new File([(await doc.save()) as Uint8Array<ArrayBuffer>], 'bloated.pdf')
    const { blob, note } = await perform('compressLight', [file])
    expect(note).toBeUndefined()
    expect(blob.size).toBeLessThan(file.size - 30000)
    expect(await wordsOf(blob)).toEqual(['Alpha page 1', 'Alpha page 2'])
  })
})
