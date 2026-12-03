import { isIP } from 'node:net'
import { APP_VERSION } from '../../version.js'
import * as repo from './repository.js'
import { searchWebForAi } from './web-search.js'
import type { WebSearchOptions } from './web-search.js'
import type { ChatSource } from './types.js'

export type DeepResearchProgress = {
  phase: 'planning' | 'searching' | 'reading' | 'synthesizing'
  detail: string
  queries?: string[]
  sourcesCount?: number
  pagesRead?: number
}

const STOPWORDS_PT = new Set([
  'o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas',
  'por', 'para', 'com', 'sem', 'sob', 'sobre', 'entre', 'que', 'qual', 'quais', 'como', 'quando',
  'onde', 'porque', 'fazer', 'fale', 'explique', 'me', 'diga', 'quero', 'saber', 'pesquise',
  'pesquisa', 'profunda', 'detalhada', 'completo', 'completa', 'mais', 'melhor', 'muito', 'muita',
  'isso', 'isto', 'esse', 'essa', 'este', 'esta', 'ser', 'estar', 'ter', 'foi', 'sao', 'são',
  'falava', 'fala', 'falar', 'poderia', 'pode', 'ajudar', 'ajuda', 'inicio', 'início', 'comecar',
  'começar', 'interessante', 'super', 'gostaria', 'preciso', 'estou', 'estudando', 'entender',
  'ola', 'olá', 'oi', 'cara', 'porfavor', 'favor', 'tipo', 'coisa', 'coisas', 'algo', 'sobre'
])

function isSafePublicUrl(rawUrl: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return false
  if (parsed.username || parsed.password) return false
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return false
  }
  const ipVersion = isIP(host)
  if (ipVersion === 4) {
    const octets = host.split('.').map(Number)
    if (
      octets[0] === 0 ||
      octets[0] === 10 ||
      octets[0] === 127 ||
      (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) ||
      (octets[0] === 169 && octets[1] === 254) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168)
    ) {
      return false
    }
  } else if (ipVersion === 6) {
    if (
      host === '::1' ||
      host === '::' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd')
    ) {
      return false
    }
  }
  return true
}

function extractKeywords(question: string): string {
  const words = question
    .replace(/[^\p{L}\p{N}\s+-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOPWORDS_PT.has(w.toLowerCase()))
  return [...new Set(words)].slice(0, 7).join(' ')
}

export function buildDeepResearchQueries(rawQuestion: string): string[] {
  const clean = rawQuestion.replace(/\s+/g, ' ').trim().slice(0, 180)
  if (!clean) return []

  const keywords = extractKeywords(clean) || clean
  const useKeywordsAsPrimary = keywords.length >= 4 && keywords.length < clean.length * 0.85
  const candidates: string[] = [useKeywordsAsPrimary ? keywords : clean]

  // Angle 2: Technical / conceptual breakdown & how it works
  if (keywords.length >= 4) {
    candidates.push(`${keywords} explicação origem contexto`)
  }

  // Angle 3: Practical comparison, examples, trade-offs or recent developments
  const hasCompare = /\b(vs|versus|compar|diferença|melhor|vantagens|desvantagens)\b/i.test(clean)
  if (hasCompare) {
    candidates.push(`${keywords} comparativo vantagens desvantagens casos de uso`)
  } else {
    candidates.push(`${keywords} exemplos práticos detalhes`)
  }

  // Deduplicate case-insensitively
  const unique: string[] = []
  const seen = new Set<string>()
  for (const q of candidates) {
    const norm = q.trim().toLowerCase()
    if (norm && !seen.has(norm)) {
      seen.add(norm)
      unique.push(q.trim().slice(0, 200))
    }
  }
  return unique.slice(0, 3)
}

export function extractReadableTextFromHtml(html: string, maxChars = 2000): string {
  const bodyMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) ||
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
    html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)
  const chunk = (bodyMatch ? bodyMatch[1] : html).slice(0, 280_000)

  const cleaned = chunk
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(?:nav|header|footer|aside|form)\b[^>]*>[\s\S]*?<\/(?:nav|header|footer|aside|form)>/gi, ' ')
    .replace(/<\/(?:p|div|h1|h2|h3|h4|li|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')

  const lines = cleaned
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 28)

  const out: string[] = []
  let total = 0
  for (const line of lines) {
    if (total + line.length > maxChars) {
      const remaining = maxChars - total
      if (remaining > 80) out.push(line.slice(0, remaining) + '…')
      break
    }
    out.push(line)
    total += line.length + 1
  }
  return out.join('\n').trim()
}

export async function fetchReadablePageExcerpt(
  url: string,
  signal: AbortSignal,
  fetchFn: typeof fetch = fetch,
  maxChars = 2000
): Promise<string | null> {
  if (!isSafePublicUrl(url)) return null
  const timeout = AbortSignal.timeout(5500)
  const combined = AbortSignal.any([signal, timeout])
  try {
    const res = await fetchFn(url, {
      method: 'GET',
      redirect: 'follow',
      signal: combined,
      headers: {
        accept: 'text/html, text/plain;q=0.9',
        'accept-language': 'pt-BR,pt;q=0.9,en;q=0.7',
        'user-agent': `CatHub/${APP_VERSION} DeepResearch`
      }
    })
    if (!res.ok) return null
    if (res.url && !isSafePublicUrl(res.url)) return null
    const contentType = (res.headers.get('content-type') || '').toLowerCase()
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) return null
    const raw = (await res.text()).slice(0, 280_000)
    const excerpt = contentType.includes('text/plain')
      ? raw.replace(/\s+/g, ' ').trim().slice(0, maxChars)
      : extractReadableTextFromHtml(raw, maxChars)
    return excerpt.length >= 120 ? excerpt : null
  } catch {
    return null
  }
}

export async function runDeepResearch(params: {
  uid: string
  question: string
  attachedSources: ChatSource[]
  signal: AbortSignal
  onProgress?: (progress: DeepResearchProgress) => Promise<void> | void
  webOptions?: WebSearchOptions
  localModelBudget?: boolean
}): Promise<{
  sources: ChatSource[]
  queries: string[]
  pagesRead: number
}> {
  const { uid, question, attachedSources, signal, onProgress, webOptions, localModelBudget } = params
  const maxLocalRag = localModelBudget ? 4 : 6
  const maxWebSources = localModelBudget ? 6 : 10
  const maxPagesToRead = localModelBudget ? 3 : 4
  const maxExcerptChars = localModelBudget ? 1200 : 2000

  const queries = buildDeepResearchQueries(question)
  if (!queries.length) {
    return { sources: attachedSources, queries: [], pagesRead: 0 }
  }

  await onProgress?.({
    phase: 'planning',
    detail: `Planejando ${queries.length} ângulos de pesquisa profunda…`,
    queries
  })

  // Collect local notes (FTS5 RAG) across all sub-queries
  const excludeIds = new Set(attachedSources.map((s) => s.id))
  const localRag: ChatSource[] = []
  for (const q of queries) {
    if (localRag.length >= maxLocalRag) break
    const hits = repo.searchNotesForRag(uid, q, excludeIds)
    for (const hit of hits) {
      if (localRag.length >= maxLocalRag) break
      if (!excludeIds.has(hit.id)) {
        excludeIds.add(hit.id)
        localRag.push(hit)
      }
    }
  }

  await onProgress?.({
    phase: 'searching',
    detail: `Buscando em notas locais (${localRag.length}) e na web (${queries.length} consultas)…`,
    queries,
    sourcesCount: attachedSources.length + localRag.length
  })

  // Run web searches in parallel across all planned queries
  const webBatches = await Promise.all(
    queries.map((q) =>
      searchWebForAi(q, signal, {
        maxResults: localModelBudget ? 4 : 5,
        ...webOptions
      }).catch(() => [] as ChatSource[])
    )
  )

  const webSources: ChatSource[] = []
  const seenUrls = new Set<string>()
  for (const batch of webBatches) {
    for (const item of batch) {
      if (webSources.length >= maxWebSources) break
      const key = (item.url || item.title).toLowerCase()
      if (seenUrls.has(key)) continue
      seenUrls.add(key)
      webSources.push({
        ...item,
        id: `web-dr-${webSources.length + 1}`
      })
    }
  }

  // Deep-read top web articles to replace short search snippets with full rich excerpts
  const toRead = webSources.slice(0, maxPagesToRead).filter((s) => Boolean(s.url))
  let pagesRead = 0
  if (toRead.length > 0 && !signal.aborted) {
    await onProgress?.({
      phase: 'reading',
      detail: `Lendo conteúdo detalhado de ${toRead.length} fontes principais…`,
      queries,
      sourcesCount: attachedSources.length + localRag.length + webSources.length
    })

    const fetchFn = webOptions?.fetchFn || fetch
    const excerpts = await Promise.all(
      toRead.map((s) => fetchReadablePageExcerpt(s.url!, signal, fetchFn, maxExcerptChars))
    )
    for (let i = 0; i < toRead.length; i++) {
      const fullText = excerpts[i]
      if (fullText) {
        toRead[i].snippet = fullText
        pagesRead++
      }
    }
  }

  const allSources = [...attachedSources, ...localRag, ...webSources]
  await onProgress?.({
    phase: 'synthesizing',
    detail: `Sintetizando resposta profunda com ${allSources.length} fontes (${pagesRead} páginas lidas na íntegra)…`,
    queries,
    sourcesCount: allSources.length,
    pagesRead
  })

  return {
    sources: allSources,
    queries,
    pagesRead
  }
}
