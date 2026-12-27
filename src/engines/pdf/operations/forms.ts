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
  popGraphicsState,
  pushGraphicsState,
  StandardFonts,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'

const name = (key: string) => PDFName.of(key)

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
async function updateAppearances(doc: PDFDocument): Promise<void> {
  const form = doc.getForm()
  const flag = form.acroForm.dict.lookup(name('NeedAppearances'))
  const stale = flag instanceof PDFBool && flag.asBoolean()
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
      // Letters outside the font, say: what is stored is the best there is.
    }
  }
}

/** The appearance a reader shows: for a box or button, the one for its state. */
function appearanceOf(widget: PDFDict): { has: boolean; ref?: PDFRef } {
  const appearances = widget.lookup(name('AP'))
  if (!(appearances instanceof PDFDict)) return { has: false }
  let entry = appearances.get(name('N'))
  const normal = appearances.lookup(name('N'))
  if (normal instanceof PDFDict) {
    const state = widget.get(name('AS')) ?? inherited(widget, name('V'))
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
function flattenWidget(page: PDFPage, widget: PDFDict): boolean {
  // Hidden (2) and NoView (32) fields don't show on screen.
  const flags = widget.lookup(name('F'))
  if (flags instanceof PDFNumber && flags.asNumber() & (2 | 32)) return true
  try {
    const { has, ref } = appearanceOf(widget)
    if (ref) draw(page, widget, ref)
    if (has) return true
  } catch {
    // Kept as a field, below.
  }
  // Nothing to draw, so it stays. Its parent would bring every other widget of the field along.
  for (const key of ['FT', 'Ff', 'V', 'DA']) {
    const value = inherited(widget, name(key))
    if (value) widget.set(name(key), value)
  }
  widget.delete(name('Parent'))
  return false
}

export async function flattenForm(doc: PDFDocument): Promise<void> {
  if (!doc.catalog.has(name('AcroForm'))) return
  try {
    await updateAppearances(doc)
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
        flattenWidget(page, annotation)
      )
    })
    // A new list, in case another page shares the old one.
    page.node.set(name('Annots'), doc.context.obj(kept))
  }
  await doc.flush()
}
