export type TextChunk = { start: number; end: number; page: number | null; line: number; section: string; text: string }

/** Stable offsets into the original text; overlap never crosses a page or section. */
export function chunkText(text: string, cursor = 0, batchSize = Infinity): { chunks: TextChunk[]; cursor: number } {
  const boundaries = [{ start: 0, page: null as number | null, section: '' }]
  let page: number | null = null, section = ''
  for (const m of text.matchAll(/^(?:\s*(?:---\s*)?(?:Página|Page)\s+(\d+)(?:\s*---)?\s*$|#{1,6}\s+(.+)$)/gim)) {
    if (m[1]) { page = Number(m[1]); section = '' }
    else section = m[2].trim().slice(0, 200)
    if (m.index === 0) boundaries[0] = { start: 0, page, section }
    else boundaries.push({ start: m.index, page, section })
  }
  const chunks: TextChunk[] = []
  let line = 1
  for (let i = 0; i < cursor; i++) if (text[i] === '\n') line++
  let b = 0
  while (cursor < text.length && chunks.length < batchSize) {
    while (b + 1 < boundaries.length && boundaries[b + 1].start <= cursor) b++
    const boundary = boundaries[b], stop = boundaries[b + 1]?.start ?? text.length
    let end = Math.min(cursor + 1800, stop)
    if (end < stop) {
      const paragraph = text.lastIndexOf('\n', end)
      const space = text.lastIndexOf(' ', end)
      const split = paragraph > cursor + 900 ? paragraph : space
      if (split > cursor + 900) end = split
    }
    const content = text.slice(cursor, end)
    if (content.trim()) chunks.push({ start: cursor, end, page: boundary.page, line, section: boundary.section, text: content })
    let next = end < stop ? Math.max(cursor + 1, end - 160) : end
    // Start overlap at a word boundary when possible.
    if (next < end && /[\p{L}\p{N}]/u.test(text[next - 1] || '')) {
      while (next < end && !/\s/u.test(text[next])) next++
    }
    for (let i = cursor; i < next; i++) if (text[i] === '\n') line++
    cursor = next
  }
  return { chunks, cursor }
}

export function cosine(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length) return 0
  let dot = 0, aa = 0, bb = 0
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2 }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0
}
