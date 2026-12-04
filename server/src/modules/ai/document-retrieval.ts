import type { ChatSource, Message } from './types.js'

const stopWords = new Set(('a o as os de da do das dos e em um uma uns umas para por com no na nos nas ao aos que qual quais como onde quando porque sobre me voce quero gostaria pode poderia favor analise analisar fale diga explique mostre liste listar coloque todos todas tudo partes parte lugares lugar aparece aparecem livro livros biblia nota notas texto textos documento documentos pagina paginas local locais isso essa esse desse dessa neste nesta recebido recebida mais outro outros outra outras foi foram').split(' '))
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function retrievalTerms(query: string): string[] {
  const words = fold(query.slice(0, 2000)).match(/[\p{L}\p{N}]{3,}/gu) || []
  const terms = words.filter(word => !stopWords.has(word))
  const expanded = terms.flatMap(word => {
    if (/^(?:crucific|cruxific|cuxific|crucifix)/.test(word))
      return ['crucific', 'crucifix', 'cruz', 'golgota', 'calvario', 'madeiro']
    return [word.length > 6 ? word.replace(/(?:coes|cao|mente|oes|ados|adas|ando|endo|indo|es|os|as|s)$/, '') : word]
  })
  return [...new Set(expanded)]
}

export function retrievalQuery(messages: Message[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && retrievalTerms(messages[i].content).length)
      return messages[i].content.slice(0, 1000)
  }
  return messages.filter(message => message.role === 'user').at(-1)?.content.slice(0, 1000) || ''
}

export type RetrievalDocument = {
  id: string; title: string; text: string; pageId?: string; assetUrl?: string
}
type Passage = { start: number; end: number; anchor: number; page?: number; line: number; reference?: string; score: number }

export function scanDocument(text: string, query: string) {
  const terms = retrievalTerms(query)
  const hits: Array<{ start: number; end: number; score: number }> = []
  if (terms.length) {
    for (const match of text.matchAll(/[\p{L}\p{N}]+/gu)) {
      const word = fold(match[0])
      const term = terms.find(term => term.length <= 4 ? word === term : word.startsWith(term))
      if (term)
        hits.push({ start: match.index, end: match.index + match[0].length,
          score: term.startsWith('crucif') ? 8 : terms.includes('crucific') && ['cruz', 'golgota', 'calvario', 'madeiro'].includes(term) ? 6 : term === terms[0] ? 4 : 3 })
    }
  }
  const pages = [...text.matchAll(/(?:^|\n)\s*(?:---\s*)?(?:P[aá]gina|Page)\s+(\d+)(?:\s*---)?\s*(?=\n|$)/gim)]
    .map(match => ({ start: match.index, page: Number(match[1]) }))
    .filter(marker => Number.isSafeInteger(marker.page) && marker.page > 0)
  const lineStarts = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1)
  const locate = (starts: number[], position: number) => {
    let lo = 0, hi = starts.length
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (starts[mid] <= position) lo = mid + 1; else hi = mid }
    return lo - 1
  }
  const pageStarts = pages.map(page => page.start)
  const passages: Passage[] = []
  const matchedPages = new Set<number>()
  for (const hit of hits) {
    const pageIndex = locate(pageStarts, hit.start)
    const page = pages[pageIndex]?.page
    if (page !== undefined) matchedPages.add(page)
    const start = Math.max(pages[pageIndex]?.start ?? 0, hit.start - 260)
    const end = Math.min(pages[pageIndex + 1]?.start ?? text.length, hit.end + 360)
    const line = locate(lineStarts, hit.start)
    const lineText = text.slice(lineStarts[line], lineStarts[line + 1] ?? text.length).trim()
    const reference = lineText.match(/^.{0,65}?\b\d{1,3}:\d{1,3}(?:[-–]\d{1,3})?/)?.[0]
    const previous = passages.at(-1)
    if (previous && start <= previous.end && end - previous.start <= 1000 && previous.page === page) {
      previous.end = Math.max(previous.end, end)
      if (hit.score > previous.score) {
        previous.score = hit.score
        previous.anchor = hit.start
        previous.line = line + 1
        previous.reference = reference
      }
      continue
    }
    passages.push({ start, end, anchor: hit.start, page, line: line + 1, score: hit.score, ...(reference ? { reference } : {}) })
  }
  return { terms, hits, passages, matchedPages: [...matchedPages], pageNumbersAvailable: pages.length > 0 }
}

export function documentSource(document: RetrievalDocument, query: string, maxChars: number, origin: 'attached' | 'rag'): ChatSource {
  query = query.slice(0, 1000)
  const scan = scanDocument(document.text, query)
  const chosen: Passage[] = []
  const excerpts: string[] = []
  let remaining = maxChars
  let clipped = false
  for (const passage of [...scan.passages].sort((a, b) => b.score - a.score || a.start - b.start)) {
    const label = `${passage.page ? `Página ${passage.page}; ` : 'Página não registrada; '}linha ${passage.line}${passage.reference ? `; ${passage.reference}` : ''}`
    if (remaining < label.length + 120) break
    const available = remaining - label.length - 6
    const start = Math.max(passage.start, Math.min(passage.anchor - Math.floor(available / 3), passage.end - available))
    const end = Math.min(passage.end, start + available)
    const excerpt = document.text.slice(start, end)
    excerpts.push(`[${label}]\n${excerpt}`)
    chosen.push({ ...passage, start, end })
    clipped ||= start > passage.start || end < passage.end
    remaining -= label.length + excerpt.length + 6
  }
  // Even with no match, disclose the searched corpus and what its opening contains.
  const snippet = excerpts.length ? excerpts.join('\n\n') : document.text.slice(0, maxChars)
  return {
    id: document.id, title: document.title, snippet, origin,
    ...(document.pageId ? { pageId: document.pageId } : {}),
    ...(document.assetUrl ? { url: document.assetUrl + '?inline=1' } : {}),
    retrieval: {
      query, terms: scan.terms, searchedCharacters: document.text.length,
      relevance: scan.passages.reduce((score, passage) => Math.max(score, passage.score), 0),
      occurrences: scan.hits.length, totalPassages: scan.passages.length,
      includedPassages: chosen.length, matchedPages: scan.matchedPages,
      pageNumbersAvailable: scan.pageNumbersAvailable,
      incomplete: scan.passages.length > chosen.length || clipped || (!scan.hits.length && document.text.length > maxChars),
      locations: chosen.map(({ score: _score, anchor: _anchor, ...location }) => location)
    }
  }
}

/** Preserve paragraph/page marker boundaries when the source is an editor note. */
export function noteDocumentText(contentJson: string, fallback: string, omitAssetLinks = false): string {
  try {
    const parts: string[] = []
    const walk = (node: { type?: string; text?: string; content?: typeof node[]; marks?: Array<{ type?: string; attrs?: { href?: string } }> }) => {
      const assetLabel = omitAssetLinks && node.marks?.some(mark => mark.type === 'link' && /^\/api\/(?:workspace\/assets|uploads)\//.test(mark.attrs?.href || ''))
      if (node.text && !assetLabel) parts.push(node.text)
      for (const child of node.content || []) walk(child)
      if (['paragraph', 'heading', 'hardBreak', 'codeBlock'].includes(node.type || '')) parts.push('\n')
    }
    walk(JSON.parse(contentJson))
    return parts.join('').trim() || fallback
  } catch { return fallback }
}
