// Pages often share one list of resources. A copy takes the whole list, and with it the pictures
// and fonts of pages that are left out, so each kept page gets a list of what it uses.
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFFlateStream,
  PDFName,
  PDFRawStream,
  PDFStream,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'

const name = (key: string) => PDFName.of(key)
const CATEGORIES = [
  'XObject',
  'Font',
  'ColorSpace',
  'Pattern',
  'Shading',
  'ExtGState',
  'Properties',
].map(name)
/** Colour spaces that apply without ever being named in a content stream. */
const IMPLIED = ['DefaultGray', 'DefaultRGB', 'DefaultCMYK']

/** Throws when the stream can't be read. */
function contentOf(stream: PDFObject | undefined): string {
  const bytes =
    stream instanceof PDFRawStream
      ? decodePDFRawStream(stream).decode()
      : stream instanceof PDFFlateStream
        ? stream.getUnencodedContents()
        : undefined
  if (!bytes) throw new Error('Unreadable content stream.')
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return text
}

/**
 * Every name written in the streams. That takes in more than what is really used, which only
 * means keeping a little more.
 */
function namesIn(streams: (PDFObject | undefined)[]): Set<string> {
  const names = new Set<string>(IMPLIED)
  for (const stream of streams)
    for (const [, written] of contentOf(stream).matchAll(/\/([^\0\t\n\f\r ()<>[\]{}/%]*)/g))
      names.add(
        written!.replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) =>
          String.fromCharCode(parseInt(hex, 16)),
        ),
      )
  return names
}

/** What has been looked at, so that forms that draw each other don't go round for ever. */
interface Seen {
  /** By the set of names being filled: a form without resources counts in every list it is used by. */
  inside: Map<Set<string>, Set<PDFObject>>
  /** Forms, patterns and fonts whose own resources are done. */
  narrowed: Set<PDFDict>
}

/**
 * A copy of `resources` with only what `used` names. Forms, patterns and drawn fonts that have no
 * resources of their own add the names they use to `used`; the others are narrowed themselves.
 */
function narrowed(resources: PDFDict, used: Set<string>, seen: Seen): PDFDict {
  const context = resources.context
  const result = context.obj({})
  for (const [key, value] of resources.entries())
    if (!CATEGORIES.includes(key)) result.set(key, value)

  const done = new Set<string>()
  // Reading one entry can add names that another category holds, so go round until nothing does.
  for (let grew = true; grew;) {
    grew = false
    for (const category of CATEGORIES) {
      const entries = resources.lookup(category)
      if (!(entries instanceof PDFDict)) continue
      let kept = result.lookup(category)
      if (!(kept instanceof PDFDict)) result.set(category, (kept = context.obj({})))
      for (const [key, value] of entries.entries()) {
        const id = `${category.asString()}${key.asString()}`
        if (done.has(id) || !used.has(key.decodeText())) continue
        done.add(id)
        grew = true
        ;(kept as PDFDict).set(key, value)
        visit(context.lookup(value), used, seen)
      }
    }
  }
  return result
}

/** Looks inside a resource that draws something of its own. */
function visit(object: PDFObject | undefined, used: Set<string>, seen: Seen): void {
  const inside = seen.inside.get(used) ?? new Set<PDFObject>()
  if (!object || inside.has(object)) return
  seen.inside.set(used, inside.add(object))
  // A colour space can be built on another one, by name.
  if (object instanceof PDFArray) {
    for (const [i, item] of object.asArray().entries())
      if (item instanceof PDFName) used.add(item.decodeText())
      else visit(object.lookup(i), used, seen)
  } else if (object instanceof PDFStream) {
    const { dict } = object
    // A form, or a tiling pattern. Pictures and other streams draw nothing by name.
    if (dict.lookup(name('Subtype')) === name('Form') || dict.has(name('PatternType')))
      scope(dict, [object], used, seen)
  } else if (object instanceof PDFDict) {
    // A font made of drawings.
    const drawings = object.lookup(name('CharProcs'))
    if (drawings instanceof PDFDict)
      scope(
        object,
        drawings.values().map((v) => object.context.lookup(v)),
        used,
        seen,
      )
    // A soft mask is a form inside a graphics state.
    const mask = object.lookup(name('SMask'))
    if (mask instanceof PDFDict) visit(mask.lookup(name('G')), used, seen)
  }
}

function scope(
  owner: PDFDict,
  streams: (PDFObject | undefined)[],
  used: Set<string>,
  seen: Seen,
): void {
  const own = owner.lookup(name('Resources'))
  if (!(own instanceof PDFDict)) {
    for (const found of namesIn(streams)) used.add(found)
  } else if (!seen.narrowed.has(owner)) {
    seen.narrowed.add(owner)
    owner.set(name('Resources'), narrowed(own, namesIn(streams), seen))
  }
}

function appearances(page: PDFPage): PDFObject[] {
  const annotations = page.node.lookup(name('Annots'))
  if (!(annotations instanceof PDFArray)) return []
  return annotations.asArray().flatMap((_, i) => {
    const annotation = annotations.lookup(i)
    const found = annotation instanceof PDFDict ? annotation.lookup(name('AP')) : undefined
    if (!(found instanceof PDFDict)) return []
    return found.values().flatMap((value) => {
      const one = found.context.lookup(value)
      if (!(one instanceof PDFDict)) return one ? [one] : []
      return one.values().flatMap((state) => one.context.lookup(state) ?? [])
    })
  })
}

/** Leaves the page's resources as they were if any of its content can't be read. */
export function narrowResources(page: PDFPage): void {
  const resources = page.node.Resources()
  if (!resources) return
  try {
    const contents = page.node.Contents()
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map((_, i) => contents.lookup(i))
        : contents
          ? [contents]
          : []
    const used = namesIn(streams)
    const seen: Seen = { inside: new Map(), narrowed: new Set() }
    for (const appearance of appearances(page)) visit(appearance, used, seen)
    page.node.set(name('Resources'), narrowed(resources, used, seen))
  } catch {
    // Keeping too much is better than losing something that shows.
  }
}
