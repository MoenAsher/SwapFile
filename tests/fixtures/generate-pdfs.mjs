// Rebuilds the PDF fixtures: node tests/fixtures/generate-pdfs.mjs (macOS, for the encrypted ones)
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib'

const out = (name) => new URL(name, import.meta.url).pathname
const A4 = [595.28, 841.89]
const LETTER = [612, 792]
const DATE = new Date('2026-01-01T00:00:00Z')

async function start() {
  const doc = await PDFDocument.create()
  doc.setCreationDate(DATE)
  doc.setModificationDate(DATE)
  // Helvetica is named, not embedded, so pdf.js needs its stand-in fonts.
  return { doc, font: await doc.embedFont(StandardFonts.Helvetica) }
}

/** Each page says which file and page it is, in text that tests can extract. */
async function labelled(name, label, pages, size = A4) {
  const { doc, font } = await start()
  for (let n = 1; n <= pages; n++) {
    const page = doc.addPage(size)
    page.drawText(`${label} page ${n}`, { x: 60, y: size[1] - 100, size: 36, font })
    page.drawRectangle({ x: 60, y: 60, width: 40 + n * 5, height: 40, color: rgb(0.1, 0.4, 0.8) })
  }
  writeFileSync(out(name), await doc.save())
}

await labelled('alpha.pdf', 'Alpha', 2)
await labelled('beta.pdf', 'Beta', 3, LETTER)
await labelled('fifty.pdf', 'Fifty', 50)

// Awkward pages: turned, cropped away from the corner, and lying down.
{
  const { doc, font } = await start()
  const turned = doc.addPage(A4)
  turned.drawText('Turned page 1', { x: 60, y: 700, size: 36, font })
  turned.setRotation(degrees(90))
  const cropped = doc.addPage(A4)
  cropped.drawText('Cropped page 2', { x: 150, y: 500, size: 36, font })
  cropped.setCropBox(100, 200, 400, 400)
  const wide = doc.addPage([A4[1], A4[0]])
  wide.drawText('Wide page 3', { x: 60, y: 400, size: 36, font })
  writeFileSync(out('awkward.pdf'), await doc.save())
}

const temp = mkdtempSync(join(tmpdir(), 'pdfs-'))

// Two pages of a noisy photo at far more detail than a page needs, which Strong can shrink.
{
  const { doc, font } = await start()
  for (const n of [1, 2]) {
    const photo = join(temp, `${n}.jpg`)
    execFileSync('ffmpeg', [
      ...['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=1860x2631,noise=alls=8:all_seed=${n}`],
      ...['-frames:v', '1', '-q:v', '7', photo],
    ])
    const page = doc.addPage(A4)
    page.drawImage(await doc.embedJpg(readFileSync(photo)), { width: A4[0], height: A4[1] })
    page.drawText(`Scan page ${n}`, { x: 60, y: 700, size: 36, font })
  }
  writeFileSync(out('scan.pdf'), await doc.save())
}

// A form somebody has filled in.
{
  const { doc, font } = await start()
  const page = doc.addPage(A4)
  page.drawText('Name', { x: 60, y: 730, size: 18, font })
  const field = doc.getForm().createTextField('name')
  field.setText('Filled in')
  field.addToPage(page, { x: 60, y: 680, width: 300, height: 32 })
  writeFileSync(out('form.pdf'), await doc.save())
}

// Chinese text in a font that isn't embedded: reading it takes a character map.
{
  const text = Buffer.from('你好', 'utf16le').swap16().toString('hex')
  const content = `BT /F1 48 Tf 60 700 Td <${text}> Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [6 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor 7 0 R >>',
    '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [-25 -254 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const at = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  writeFileSync(out('chinese.pdf'), pdf, 'latin1')
}

// One that asks for a password to open, and one that opens but restricts what may be done with it.
{
  const script = join(temp, 'encrypt.swift')
  writeFileSync(
    script,
    `import Foundation
import PDFKit
let a = CommandLine.arguments
let doc = PDFDocument(url: URL(fileURLWithPath: a[1]))!
let user: [PDFDocumentWriteOption: Any] = [.userPasswordOption: "secret", .ownerPasswordOption: "owner"]
let owner: [PDFDocumentWriteOption: Any] = [.ownerPasswordOption: "owner"]
guard doc.write(to: URL(fileURLWithPath: a[2]), withOptions: user),
  doc.write(to: URL(fileURLWithPath: a[3]), withOptions: owner) else { exit(1) }
`,
  )
  execFileSync('swift', [script, out('alpha.pdf'), out('encrypted.pdf'), out('restricted.pdf')])
}

rmSync(temp, { recursive: true })
