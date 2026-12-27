import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import {
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  StandardFonts,
  type PDFContext,
  type PDFObject,
  type PDFRef,
} from 'pdf-lib'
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

const saved = async (doc: PDFDocument, name: string) =>
  new File([(await doc.save({ updateFieldAppearances: false })) as Uint8Array<ArrayBuffer>], name)

describe('what a field shows is what gets drawn', () => {
  /** A one-field form on A4, its field at 60,680 to 360,712. */
  async function form() {
    const doc = await PDFDocument.create()
    const page = doc.addPage([595, 842])
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const field = doc.getForm().createTextField('name')
    field.addToPage(page, { x: 60, y: 680, width: 300, height: 32 })
    const widget = field.acroField.getWidgets()[0]!
    await doc.flush()
    /** An appearance of our own making, as other programs write them. */
    const appearance = (content: string, entries: Record<string, number[]>) =>
      widget.setNormalAppearance(
        doc.context.register(
          doc.context.stream(content, {
            Type: 'XObject',
            Subtype: 'Form',
            Resources: { Font: { F0: font.ref } },
            ...entries,
          }),
        ),
      )
    return { doc, field, widget, appearance }
  }

  const merged = async (doc: PDFDocument) =>
    (await textsOf((await perform('merge', [[await saved(doc, 'form.pdf')]])).blob))[0]!.runs

  it('redraws a stale appearance when the form says NeedAppearances', async () => {
    const { doc, field } = await form()
    field.updateAppearances(await doc.embedFont(StandardFonts.Helvetica))
    field.acroField.dict.set(PDFName.of('V'), PDFString.of('Jane Doe'))
    doc.getForm().acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
    const [run] = await merged(doc)
    expect(run?.str).toBe('Jane Doe')
    expect(run!.x).toBeGreaterThanOrEqual(60)
    expect(run!.x).toBeLessThan(70)
    expect(run!.y).toBeGreaterThan(130)
    expect(run!.y).toBeLessThan(162)
  })

  it('keeps a value with letters outside the font as a field, for the reader to draw', async () => {
    const { doc, field, appearance } = await form()
    appearance('BT /F0 12 Tf 2 10 Td (stored) Tj ET', { BBox: [0, 0, 300, 32] })
    field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('Łukasz Żółć'))
    doc.getForm().acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
    const file = await saved(doc, 'form.pdf')
    const twice = [1, 1].map((page) => ({ page, turn: 0 as const }))
    const [part] = await perform('split', [file, { by: 'every', pages: 1 }])
    for (const [blob, pages] of [
      [(await perform('merge', [[file, file]])).blob, 2],
      // The same page twice shares its one field.
      [(await perform('organize', [file, twice])).blob, 1],
      [part!.blob, 1],
    ] as const) {
      const out = await load(blob)
      const form = out.getForm()
      expect(form.acroForm.dict.lookup(PDFName.of('NeedAppearances'))).toBe(PDFBool.True)
      expect(form.getFields().map((f) => f.getName())).toEqual(
        Array.from({ length: pages }, (_, i) => `field-${i + 1}`),
      )
      for (const f of form.getFields())
        expect(form.getTextField(f.getName()).getText()).toBe('Łukasz Żółć')
      expect(await latin1(blob)).not.toContain('SwapfileKept')
      await withPdf(blob, async (pdf) => {
        const [widget] = await (await pdf.getPage(pages)).getAnnotations()
        expect(widget).toMatchObject({ fieldValue: 'Łukasz Żółć' })
        const { fnArray } = await (await pdf.getPage(pages)).getOperatorList()
        expect(fnArray).toContain(OPS.showText)
      })
    }
  })

  it('goes by the state of a checkbox, also when appearances are stale', async () => {
    const doc = await PDFDocument.create()
    const box = doc.getForm().createCheckBox('agree')
    box.addToPage(doc.addPage([200, 200]), { x: 20, y: 20, width: 20, height: 20 })
    const drawn = async () => {
      const { blob } = await perform('merge', [[await saved(doc, 'box.pdf')]])
      return withPdf(blob, async (pdf) => (await (await pdf.getPage(1)).getOperatorList()).fnArray)
    }
    await doc.flush()
    const empty = await drawn()
    box.check()
    expect(await drawn()).not.toEqual(empty)
    box.acroField.getWidgets()[0]!.dict.set(PDFName.of('AS'), PDFName.of('Off'))
    doc.getForm().acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
    expect(await drawn()).toEqual(empty)
  })

  it('trusts the value over the state of a radio button when appearances are stale', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([200, 200])
    const group = doc.getForm().createRadioGroup('pick')
    group.addOptionToPage('a', page, { x: 20, y: 20, width: 20, height: 20 })
    group.addOptionToPage('b', page, { x: 120, y: 20, width: 20, height: 20 })
    group.select('b')
    await doc.flush()
    const drawn = async () => {
      const { blob } = await perform('merge', [[await saved(doc, 'radio.pdf')]])
      return withPdf(blob, async (pdf) => (await (await pdf.getPage(1)).getOperatorList()).fnArray)
    }
    const right = await drawn()
    for (const { dict } of group.acroField.getWidgets())
      dict.set(PDFName.of('AS'), PDFName.of('Off'))
    expect(await drawn()).not.toEqual(right)
    doc.getForm().acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
    expect(await drawn()).toEqual(right)
  })

  const at = (runs: Awaited<ReturnType<typeof merged>>) =>
    runs.map((r) => [r.str, ...[r.x, r.y, r.dx, r.dy].map((n) => Math.round(n) + 0)])

  it('maps a BBox that is not at the origin onto the Rect', async () => {
    const { doc, appearance } = await form()
    appearance('BT /F0 24 Tf 70 690 Td (Jane Doe) Tj ET', { BBox: [60, 680, 360, 712] })
    expect(at(await merged(doc))).toEqual([['Jane Doe', 70, 842 - 690, 1, 0]])
  })

  it('takes a Rect with its corners the wrong way round, and scales to it', async () => {
    const { doc, widget, appearance } = await form()
    appearance('BT /F0 12 Tf 10 5 Td (half) Tj ET', { BBox: [0, 0, 150, 16] })
    widget.dict.set(PDFName.of('Rect'), doc.context.obj([360, 712, 60, 680]))
    expect(at(await merged(doc))).toEqual([['half', 80, 842 - 690, 1, 0]])
  })

  it('turns a rotated widget by its Matrix', async () => {
    const { doc, widget, appearance } = await form()
    // Reading upwards in a tall box.
    widget.dict.set(PDFName.of('Rect'), doc.context.obj([60, 400, 92, 700]))
    appearance('BT /F0 12 Tf 10 8 Td (up) Tj ET', {
      BBox: [0, 0, 300, 32],
      Matrix: [0, 1, -1, 0, 0, 0],
    })
    expect(at(await merged(doc))).toEqual([['up', 92 - 8, 842 - 410, 0, -1]])
  })
})

describe('pages that share one list of resources', () => {
  /** Noise, so that it can be found in a file and can't be squeezed. */
  const noise = (seed: number) =>
    Uint8Array.from({ length: 40_000 }, (_, i) => (Math.imul(i + seed, 2654435761) >>> 13) & 255)
  const image = (context: PDFContext, seed: number) =>
    context.register(
      context.stream(noise(seed), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 200,
        Height: 200,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 8,
      }),
    )
  const holds = async (blob: Blob, seed: number) =>
    (await latin1(blob)).includes(Buffer.from(noise(seed)).toString('latin1'))

  /**
   * Page 1 draws image A, a form without resources that draws image C, a form that was handed
   * the whole shared list, and a tiling pattern. Page 2 draws image B.
   */
  async function shared(firstContent?: (context: PDFContext) => PDFRef) {
    const doc = await PDFDocument.create()
    const { context } = doc
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const resources = context.obj({})
    const list = context.register(resources)
    const form = (content: string, extra: Record<string, PDFObject> = {}) =>
      context.register(
        context.stream(content, {
          Type: 'XObject',
          Subtype: 'Form',
          BBox: [0, 0, 200, 200],
          ...extra,
        }),
      )
    const pattern = context.register(
      context.stream('1 0 0 rg 0 0 5 5 re f', {
        PatternType: 1,
        PaintType: 1,
        TilingType: 1,
        BBox: [0, 0, 10, 10],
        XStep: 10,
        YStep: 10,
        Resources: {},
      }),
    )
    resources.set(
      PDFName.of('XObject'),
      context.obj({
        A: image(context, 1),
        B: image(context, 2),
        C: image(context, 3),
        Bare: form('q 20 0 0 20 0 0 cm /C Do Q'),
        Handed: form('BT /F 12 Tf 20 20 Td (inside) Tj ET', { Resources: list }),
      }),
    )
    resources.set(PDFName.of('Font'), context.obj({ F: font.ref }))
    resources.set(PDFName.of('Pattern'), context.obj({ P: pattern }))
    const one =
      'BT /F 12 Tf 20 180 Td (one) Tj ET q 50 0 0 50 50 50 cm /A Do Q /Bare Do /Handed Do ' +
      '/Pattern cs /P scn 120 120 40 40 re f'
    const contents = [
      firstContent?.(context) ?? context.register(context.stream(one)),
      context.register(
        context.stream('BT /F 12 Tf 20 180 Td (two) Tj ET q 50 0 0 50 0 0 cm /B Do Q'),
      ),
    ]
    for (const content of contents) {
      const page = doc.addPage([200, 200])
      page.node.set(PDFName.of('Resources'), list)
      page.node.set(PDFName.of('Contents'), content)
    }
    return saved(doc, 'shared.pdf')
  }

  /** What the page draws, and its words. */
  const drawn = (blob: Blob) =>
    withPdf(blob, async (pdf) => {
      const page = await pdf.getPage(1)
      const { items } = await page.getTextContent()
      return {
        ops: (await page.getOperatorList()).fnArray,
        words: items.map((i) => ('str' in i ? i.str : '')),
      }
    })

  it.each([
    ['organize', (f: File) => perform('organize', [f, [{ page: 1, turn: 0 }]])],
    [
      'split',
      async (f: File) => (await perform('split', [f, { by: 'ranges', ranges: [[1, 1]] }]))[0]!,
    ],
  ])('%s leaves a left-out page’s picture behind', async (_name, keepFirst) => {
    const file = await shared()
    const { blob } = await keepFirst(file)
    expect(await holds(file, 2)).toBe(true)
    expect(await holds(blob, 2)).toBe(false)
    expect(await holds(blob, 1)).toBe(true)
    expect(await holds(blob, 3)).toBe(true)
    expect(blob.size).toBeLessThan(file.size - 35_000)
    expect(await drawn(blob)).toEqual(await drawn(file))
  })

  it('gives the other page only its own', async () => {
    const { blob } = await perform('organize', [await shared(), [{ page: 2, turn: 0 }]])
    expect([await holds(blob, 1), await holds(blob, 2), await holds(blob, 3)]).toEqual([
      false,
      true,
      false,
    ])
  })

  it('keeps a colour space that another one is built on', async () => {
    const doc = await PDFDocument.load(await (await shared()).arrayBuffer())
    const { context } = doc
    const [page] = doc.getPages()
    const resources = page!.node.Resources()!
    resources.set(
      PDFName.of('ColorSpace'),
      context.obj({
        Idx: ['Indexed', 'Base', 0, PDFHexString.of('00ff00')],
        Base: ['CalRGB', { WhitePoint: [0.95, 1, 1.09] }],
        Other: ['CalGray', { WhitePoint: [0.95, 1, 1.09] }],
      }),
    )
    page!.node.set(
      PDFName.of('Contents'),
      context.register(context.stream('/Idx cs 0 sc 0 0 50 50 re f')),
    )
    const file = await saved(doc, 'indexed.pdf')
    const { blob } = await perform('organize', [file, [{ page: 1, turn: 0 }]])
    const kept = (await load(blob)).getPage(0).node.Resources()!.lookup(PDFName.of('ColorSpace'))
    expect((kept as PDFDict).keys().map(String)).toEqual(['/Idx', '/Base'])
  })

  it.each<[string, (to: PDFRef) => { page?: object; annotation?: object }]>([
    [
      'a link’s next action',
      (to) => ({
        annotation: {
          Subtype: 'Link',
          A: {
            S: 'URI',
            URI: PDFString.of('https://example.com'),
            Next: { S: 'GoTo', D: [to, 'Fit'] },
          },
        },
      }),
    ],
    [
      'a link’s other actions',
      (to) => ({
        annotation: { Subtype: 'Link', AA: { E: { S: 'GoTo', D: [to, 'Fit'] } } },
      }),
    ],
    ['a stamp', (to) => ({ annotation: { Subtype: 'Stamp', A: { S: 'GoTo', D: [to, 'Fit'] } } })],
    [
      'a field without a form',
      (to) => ({
        annotation: { Subtype: 'Widget', A: { S: 'GoTo', D: [to, 'Fit'] } },
      }),
    ],
    ['the page’s own actions', (to) => ({ page: { O: { S: 'GoTo', D: [to, 'Fit'] } } })],
  ])('leaves a page behind that %s leads to', async (_name, make) => {
    const doc = await PDFDocument.load(await (await shared()).arrayBuffer())
    const [one, two] = doc.getPages()
    const { page, annotation } = make(two!.ref)
    if (page)
      one!.node.set(PDFName.of('AA'), doc.context.obj(page as object as Record<string, never>))
    if (annotation)
      one!.node.set(
        PDFName.of('Annots'),
        doc.context.obj([
          { Type: 'Annot', Rect: [0, 0, 9, 9], ...annotation } as object as Record<string, never>,
        ]),
      )
    const file = await saved(doc, 'leads.pdf')
    const { blob } = await perform('organize', [file, [{ page: 1, turn: 0 }]])
    expect(await holds(blob, 2)).toBe(false)
    if (_name.includes('next')) {
      const [link] = await withPdf(blob, async (pdf) => (await pdf.getPage(1)).getAnnotations())
      expect(link!.url).toBe('https://example.com/')
    }
  })

  it('keeps everything for a page whose content cannot be read', async () => {
    const file = await shared((context) =>
      context.register(context.stream('not deflated', { Filter: 'FlateDecode' })),
    )
    const { blob } = await perform('organize', [file, [{ page: 1, turn: 0 }]])
    expect(await holds(blob, 2)).toBe(true)
    const resources = (await load(blob)).getPage(0).node.Resources()!
    expect((resources.lookup(PDFName.of('XObject')) as PDFDict).keys()).toHaveLength(5)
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
const plainJpeg = () => readJpeg(bytesOf('photo.jpg')).bare!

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
    await expect(perform('fromImages', [[broken], fit], convert)).rejects.toThrow(
      `broken.jpg: ${UNREADABLE}`,
    )
  })

  /** `plainJpeg` with `bytes` put in just before the first `marker`. */
  function spoiled(marker: number, bytes: number[]): File {
    const jpeg = plainJpeg()
    const at = jpeg.findIndex((byte, i) => byte === 0xff && jpeg[i + 1] === marker)
    return new File(
      [new Uint8Array([...jpeg.subarray(0, at), ...bytes, ...jpeg.subarray(at)])],
      'odd.jpg',
    )
  }

  it.each([
    ['the first table', 0xdb],
    ['the scan', 0xda],
  ])('skips stray bytes before %s, as decoders do', async (_where, marker) => {
    const { blob } = await perform('fromImages', [[spoiled(marker, [0, 0, 0xff, 0, 7])], fit])
    expect(await latin1(blob)).toContain(Buffer.from(plainJpeg()).toString('latin1'))
  })

  it('has a JPG it cannot follow converted, and never writes one without its picture', async () => {
    // A segment that claims to run past the end of the file.
    const file = spoiled(0xda, [0xff, 0xe3, 0xff, 0xff])
    expect(readJpeg(new Uint8Array(await file.arrayBuffer())).bare).toBeNull()
    const convert = vi.fn<Tools['convert']>(async () => ({
      ok: true,
      blob: new Blob([plainJpeg()]),
    }))
    await perform('fromImages', [[file], fit], convert)
    expect(convert.mock.calls).toEqual([[0, 'jpg']])
    await expect(
      perform('fromImages', [[file], fit], async () => ({ ok: true, blob: file })),
    ).rejects.toThrow(`odd.jpg: ${UNREADABLE}`)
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

  it('says so and returns the original when the range has none of its pages', async () => {
    const file = fixture('alpha.pdf')
    const result = await mark({ ranges: [[5, 9]] }, file)
    expect(result).toEqual({ blob: file, note: 'Nothing to mark: this PDF has 2 pages.' })
    expect((await mark({ ranges: [[2, 9]] }, file)).note).toBeUndefined()
  })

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
