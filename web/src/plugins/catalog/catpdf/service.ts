import { PDFDocument, StandardFonts, degrees } from 'pdf-lib'

export async function mergePdfBuffers(buffers: ArrayBuffer[]): Promise<Uint8Array> {
  if (buffers.length === 0) throw new Error('Selecione ao menos um arquivo PDF.')
  const merged = await PDFDocument.create()
  for (const buf of buffers) {
    const doc = await PDFDocument.load(buf)
    const copied = await merged.copyPages(doc, doc.getPageIndices())
    copied.forEach((p) => merged.addPage(p))
  }
  return merged.save()
}

export async function extractPdfPageRange(
  buffer: ArrayBuffer,
  fromPage1Based: number,
  toPage1Based: number,
  rotateDeg = 0
): Promise<Uint8Array> {
  const src = await PDFDocument.load(buffer)
  const total = src.getPageCount()
  const start = Math.max(1, Math.min(total, fromPage1Based))
  const end = Math.max(start, Math.min(total, toPage1Based))
  const indices: number[] = []
  for (let p = start; p <= end; p++) indices.push(p - 1)
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, indices)
  for (const page of pages) {
    if (rotateDeg % 360 !== 0) {
      page.setRotation(degrees((page.getRotation().angle + rotateDeg) % 360))
    }
    out.addPage(page)
  }
  return out.save()
}

export async function createPdfFromText(title: string, body: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([595, 842])
  page.drawText(title.slice(0, 80), { x: 48, y: 780, size: 18, font })
  const lines = body.split(/\r?\n/).slice(0, 45)
  let y = 745
  for (const line of lines) {
    page.drawText(line.slice(0, 88), { x: 48, y, size: 11, font })
    y -= 15
    if (y < 48) break
  }
  return doc.save()
}
