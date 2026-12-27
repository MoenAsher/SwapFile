// Draws what a form shows onto its pages, because a copied page doesn't bring the form with it.
import {
  concatTransformationMatrix,
  drawObject,
  PDFArray,
  PDFBool,
  PDFButton,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRadioGroup,
  PDFRef,
  PDFStream,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  StandardFonts,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'

const name = (key: string) => PDFName.of(key)
/** Marks a widget that has to stay a field, until the new document has a form for it. */
const KEPT = name('SwapfileKept')

interface Findings {
  /** The form says its stored appearances can't be trusted. */
  stale: boolean
  /** Widgets whose value the font has no letters for. A reader's own fonts may well have them. */
  undrawable: Set<PDFDict>
}

/** What a widget leaves to the field above it. */
function inherited(dict: PDFDict, key: PDFName): PDFObject | undefined {
  const seen = new Set<PDFDict>()
  for (let at: unknown = dict; at instanceof PDFDict && !seen.has(at);) {
    seen.add(at)
    const value = at.get(key)
    if (value) return value
    at = at.lookup(name('Parent'))
  }
  return undefined
}

function numbers(dict: PDFDict, key: string, otherwise: number[]): number[] {
  const array = dict.lookup(name(key))
  if (!(array instanceof PDFArray)) return otherwise
  return otherwise.map((fallback, i) => {
    const value = array.lookup(i)
    return value instanceof PDFNumber ? value.asNumber() : fallback
  })
}

/**
 * Makes the appearances show what the fields hold. A form with NeedAppearances says that the
 * stored ones can't be trusted; a field without any needs one in every form.
 */
async function updateAppearances(doc: PDFDocument, findings: Findings): Promise<void> {
  const form = doc.getForm()
  const flag = form.acroForm.dict.lookup(name('NeedAppearances'))
  const stale = flag instanceof PDFBool && flag.asBoolean()
  findings.stale = stale
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const field of form.getFields()) {
    // Boxes, radio buttons and push buttons keep their own drawings, which carry their design.
    const holdsText = !(
      field instanceof PDFCheckBox ||
      field instanceof PDFRadioGroup ||
      field instanceof PDFButton
    )
    try {
      if ((stale && holdsText) || field.needsAppearancesUpdate())
        field.defaultUpdateAppearances(font)
    } catch {
      if (holdsText)
        for (const { dict } of field.acroField.getWidgets()) findings.undrawable.add(dict)
    }
  }
}

/** The appearance a reader shows: for a box or button, the one for its state. */
function appearanceOf(widget: PDFDict, stale: boolean): { has: boolean; ref?: PDFRef } {
  const appearances = widget.lookup(name('AP'))
  if (!(appearances instanceof PDFDict)) return { has: false }
  let entry = appearances.get(name('N'))
  const normal = appearances.lookup(name('N'))
  if (normal instanceof PDFDict) {
    const value = inherited(widget, name('V'))
    // Of a stale group of radio buttons, readers go by the group's value; of a checkbox, by its state.
    const flags = inherited(widget, name('Ff'))
    const radio = flags instanceof PDFNumber && (flags.asNumber() & (1 << 15)) !== 0
    const state =
      stale && radio && value instanceof PDFName ? value : (widget.get(name('AS')) ?? value)
    entry = (state instanceof PDFName ? normal.get(state) : undefined) ?? normal.get(name('Off'))
    return { has: true, ref: entry instanceof PDFRef ? entry : undefined }
  }
  return entry instanceof PDFRef && normal instanceof PDFStream
    ? { has: true, ref: entry }
    : { has: false }
}

/**
 * Places an appearance as ISO 32000, 12.5.5 says: the box around its BBox, after its Matrix, is
 * scaled and moved onto the widget's Rect.
 */
function draw(page: PDFPage, widget: PDFDict, ref: PDFRef): void {
  const stream = page.doc.context.lookup(ref, PDFStream)
  const [a, b, c, d, e, f] = numbers(stream.dict, 'Matrix', [1, 0, 0, 1, 0, 0])
  const [left, bottom, right, top] = numbers(stream.dict, 'BBox', [0, 0, 0, 0])
  const corners = [left!, right!].flatMap((x) =>
    [bottom!, top!].map((y) => [a! * x + c! * y + e!, b! * x + d! * y + f!] as const),
  )
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  const [x1, y1, x2, y2] = numbers(widget, 'Rect', [0, 0, 0, 0])
  const sx = Math.abs(x2! - x1!) / (Math.max(...xs) - Math.min(...xs))
  const sy = Math.abs(y2! - y1!) / (Math.max(...ys) - Math.min(...ys))
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) return
  stream.dict.set(name('Subtype'), name('Form'))
  const key = page.node.newXObject('FlatWidget', ref)
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(
      sx,
      0,
      0,
      sy,
      Math.min(x1!, x2!) - Math.min(...xs) * sx,
      Math.min(y1!, y2!) - Math.min(...ys) * sy,
    ),
    drawObject(key),
    popGraphicsState(),
  )
}

/** True when the widget is done with, and can be taken off its page. */
function flattenWidget(page: PDFPage, widget: PDFDict, findings: Findings): boolean {
  // Hidden (2) and NoView (32) fields don't show on screen.
  const flags = widget.lookup(name('F'))
  if (flags instanceof PDFNumber && flags.asNumber() & (2 | 32)) return true
  const undrawable = findings.undrawable.has(widget)
  if (!undrawable) {
    try {
      const { has, ref } = appearanceOf(widget, findings.stale)
      if (ref) draw(page, widget, ref)
      if (has) return true
    } catch {
      // Kept as a field, below.
    }
  }
  // Nothing to draw, so it stays. Its parent would bring every other widget of the field along.
  const form = page.doc.catalog.lookup(name('AcroForm'))
  for (const key of ['FT', 'Ff', 'V', 'DA', 'Q', 'MaxLen', 'Opt']) {
    const value =
      inherited(widget, name(key)) ?? (form instanceof PDFDict ? form.get(name(key)) : undefined)
    if (value) widget.set(name(key), value)
  }
  if (undrawable) {
    widget.delete(name('AP'))
    widget.set(KEPT, PDFBool.True)
    const resources = form instanceof PDFDict ? form.lookup(name('DR')) : undefined
    const fonts = resources instanceof PDFDict ? resources.get(name('Font')) : undefined
    if (fonts) widget.set(name('DR'), page.doc.context.obj({ Font: fonts }))
  }
  widget.delete(name('Parent'))
  return false
}

export async function flattenForm(doc: PDFDocument): Promise<void> {
  if (!doc.catalog.has(name('AcroForm'))) return
  const findings: Findings = { stale: false, undrawable: new Set() }
  try {
    await updateAppearances(doc, findings)
  } catch {
    // A form pdf-lib can't read: its stored appearances are drawn as they are.
  }
  for (const page of doc.getPages()) {
    const annotations = page.node.lookup(name('Annots'))
    if (!(annotations instanceof PDFArray)) continue
    const kept = annotations.asArray().filter((_, i) => {
      const annotation = annotations.lookup(i)
      return !(
        annotation instanceof PDFDict &&
        annotation.lookup(name('Subtype')) === name('Widget') &&
        flattenWidget(page, annotation, findings)
      )
    })
    // A new list, in case another page shares the old one.
    page.node.set(name('Annots'), doc.context.obj(kept))
  }
  await doc.flush()
}

/** Gives the fields that couldn't be drawn a form of their own, so that readers show their values. */
export function adoptFields(doc: PDFDocument): void {
  const fields: PDFRef[] = []
  const fonts = doc.context.obj({})
  for (const page of doc.getPages()) {
    const annotations = page.node.lookup(name('Annots'))
    if (!(annotations instanceof PDFArray)) continue
    for (const [i, ref] of annotations.asArray().entries()) {
      const widget = annotations.lookup(i)
      if (!(widget instanceof PDFDict) || !widget.has(KEPT)) continue
      widget.delete(KEPT)
      const field = ref instanceof PDFRef ? ref : doc.context.register(widget)
      annotations.set(i, field)
      fields.push(field)
      // Fields with the same name would share one value.
      widget.set(name('T'), PDFString.of(`field-${fields.length}`))
      const resources = widget.lookup(name('DR'))
      const own = resources instanceof PDFDict ? resources.lookup(name('Font')) : undefined
      if (own instanceof PDFDict)
        for (const [key, font] of own.entries()) if (!fonts.has(key)) fonts.set(key, font)
    }
  }
  if (!fields.length) return
  doc.catalog.set(
    name('AcroForm'),
    doc.context.obj({ Fields: fields, NeedAppearances: true, DR: { Font: fonts } }),
  )
}
