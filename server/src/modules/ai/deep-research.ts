import { fetchPublicPage } from './public-page.js'
import { fitResearchContext, rankResearchSources, relevantPagePassages } from './research-ranking.js'
import * as repo from './repository.js'
import { searchWebForAi, sanitizeExternalUrl } from './web-search.js'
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

function extractKeywords(question: string): string {
  const words = question
    .replace(/[^\p{L}\p{N}\s+-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOPWORDS_PT.has(w.toLowerCase()))
  return [...new Set(words)].slice(0, 7).join(' ')
}

export function buildDeepResearchQueries(rawQuestion: string): string[] {
  const clean = rawQuestion.replace(/\s+/g, ' ').trim().slice(0, 240)
  if (!clean) return []

  const links = clean.match(/https?:\/\/[^\s<>]+/gi) || []
  const sites = [...new Set([...(clean.match(/\bsite:[a-z0-9.-]+/gi) || []), ...links.flatMap(link => {
    try { return ['site:' + new URL(link).hostname] } catch { return [] }
  })])]
  const scoped = clean.replace(/\bsite:[a-z0-9.-]+|https?:\/\/[^\s<>]+/gi, '').trim()
  const keywords = extractKeywords(scoped) || scoped
  const useKeywordsAsPrimary = keywords.length >= 4 && keywords.length < clean.length * 0.85
  const precise = /site:|"|\b(?:20\d{2}|[A-Z]{2,})\b/.test(clean)
  const candidates: string[] = [precise ? clean : useKeywordsAsPrimary ? keywords : clean]

  // Angle 2: Technical / conceptual breakdown & how it works
  if (keywords.length >= 4) {
    candidates.push(`${keywords} ${/\b(api|sdk|software|sqlite|postgres|python|react|node|código|programa)/i.test(scoped) ? 'documentação oficial' : 'fontes conceitos contexto'} ${sites.join(' ')}`)
  }

  // Angle 3: Practical comparison, examples, trade-offs or recent developments
  const hasCompare = /\b(vs|versus|compar|diferen|melhor|vantagen|desvantagen)/i.test(clean)
  if (hasCompare) {
    candidates.push(`${keywords} comparativo vantagens desvantagens casos de uso ${sites.join(' ')}`)
  } else {
    candidates.push(`${keywords} exemplos práticos detalhes ${sites.join(' ')}`)
  }

  // Deduplicate case-insensitively
  const unique: string[] = []
  const seen = new Set<string>()
  for (const q of candidates) {
    const norm = q.trim().toLowerCase()
    if (norm && !seen.has(norm)) {
      seen.add(norm)
      unique.push((sites.length ? `${sites.join(' ')} ${q.replace(/\bsite:[a-z0-9.-]+/gi, '')}` : q).replace(/\s+/g, ' ').trim().slice(0, 240))
    }
  }
  return unique.slice(0, 3)
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…')
    .replace(/&#(\d+);/g, (_all, code) => {
      const n = Number(code)
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
    })
    .replace(/&#x([\da-f]+);/gi, (_all, hex) => {
      const n = parseInt(hex, 16)
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
    })
}

function extractHtmlTitle(html: string): string | null {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)
  if (!match) return null
  const title = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 140)
  return title.length >= 2 ? title : null
}

function cleanHtmlFragment(fragment: string, maxChars: number): string {
  const cleaned = decodeHtmlEntities(
    fragment
      .slice(0, 280_000)
      .replace(/<script\b[^>]*>[\s\S]*?(?:<\/script>|$)/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?(?:<\/style>|$)/gi, ' ')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<(?:nav|header|footer|aside|form)\b[^>]*>[\s\S]*?<\/(?:nav|header|footer|aside|form)>/gi, ' ')
      .replace(/<\/(?:p|div|h1|h2|h3|h4|li|tr|section|article)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )

  const lines = cleaned
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 3)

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

export function extractReadableTextFromHtml(html: string, maxChars = 2000): string {
  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)
  if (articleMatch) {
    const articleText = cleanHtmlFragment(articleMatch[1], maxChars)
    if (articleText.length >= 300 || !/<(?:main|body)\b/i.test(html)) return articleText
  }
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)
  if (mainMatch) {
    const mainText = cleanHtmlFragment(mainMatch[1], maxChars)
    if (mainText.length >= 200) return mainText
  }
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)
  return cleanHtmlFragment(bodyMatch ? bodyMatch[1] : html, maxChars)
}

function decoderForContentType(contentType: string): TextDecoder {
  const match = contentType.match(/charset\s*=\s*["']?([a-z0-9._-]+)/i)
  if (match) {
    try { return new TextDecoder(match[1].trim()) } catch { /* fallback to utf-8 */ }
  }
  return new TextDecoder('utf-8')
}

async function fetchReadablePage(
  url: string,
  signal: AbortSignal,
  fetchFn?: typeof fetch,
  maxChars = 2000,
  query = ''
): Promise<{ excerpt: string; title: string | null } | null> {
  const timeout = AbortSignal.timeout(6500)
  const combined = AbortSignal.any([signal, timeout])
  try {
    const res = await fetchPublicPage(url, combined, fetchFn)
    if (!res?.ok) return null
    const contentType = (res.headers.get('content-type') || '').toLowerCase()
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) return null
    const reader = res.body?.getReader()
    if (!reader) return null
    const decoder = decoderForContentType(contentType); let raw = '', bytes = 0
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) { raw += decoder.decode(); break }
        const available = Math.max(0, 600_000 - bytes)
        raw += decoder.decode(chunk.value.subarray(0, available), { stream: true })
        bytes += Math.min(chunk.value.byteLength, available)
        if (chunk.value.byteLength > available) { raw += decoder.decode(); break }
      }
    } finally { await reader.cancel().catch(() => {}) }
    const isPlain = contentType.includes('text/plain')
    const readable = isPlain ? raw : extractReadableTextFromHtml(raw, 240_000)
    const excerpt = relevantPagePassages(readable, query, maxChars)
    if (excerpt.length < 120) return null
    return { excerpt, title: isPlain ? null : extractHtmlTitle(raw) }
  } catch {
    signal.throwIfAborted()
    return null
  }
}

export async function fetchReadablePageExcerpt(
  url: string,
  signal: AbortSignal,
  fetchFn?: typeof fetch,
  maxChars = 2000,
  query = ''
): Promise<string | null> {
  const page = await fetchReadablePage(url, signal, fetchFn, maxChars, query)
  return page?.excerpt ?? null
}

export async function runDeepResearch(params: {
  uid: string
  question: string
  attachedSources: ChatSource[]
  signal: AbortSignal
  onProgress?: (progress: DeepResearchProgress) => Promise<void> | void
  webOptions?: WebSearchOptions
  localModelBudget?: boolean
  depth?: 'quick' | 'deep'
  contextBudget?: number
  useLibrary?: boolean
}): Promise<{
  sources: ChatSource[]
  queries: string[]
  pagesRead: number
  notices: string[]
}> {
  const { uid, question, attachedSources, signal, onProgress, webOptions, localModelBudget } = params
  const maxLocalRag = localModelBudget ? 4 : 6
  const quick = params.depth === 'quick'
  const maxWebSources = quick ? 5 : 10
  const maxPagesToRead = quick ? 3 : 6
  const maxExcerptChars = 3200
  const notices: string[] = []

  const queries = buildDeepResearchQueries(question).slice(0, quick ? 1 : 3)
  if (!queries.length) {
    return { sources: attachedSources, queries: [], pagesRead: 0, notices: ['Não há uma consulta de pesquisa válida.'] }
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
    signal.throwIfAborted()
    if (params.useLibrary === false) break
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
        maxResults: 8,
        ...webOptions
      }).catch(() => { signal.throwIfAborted(); return [] as ChatSource[] })
    )
  )

  let webSources: ChatSource[] = (question.match(/https?:\/\/[^\s<>]+/gi) || []).flatMap(raw => {
    const url = sanitizeExternalUrl(raw.replace(/[.,;!?]+$/, ''))
    return url ? [{ id: 'web-direct', title: `Site informado: ${new URL(url).hostname}`, url, snippet: 'URL informada pelo usuário; conteúdo ainda não lido.', origin: 'web' as const }] : []
  })
  const seenUrls = new Set(webSources.map(source => source.url!.toLowerCase()))
  for (const batch of webBatches) {
    for (const item of batch) {
      const key = (item.url || item.title).toLowerCase()
      if (seenUrls.has(key)) continue
      seenUrls.add(key)
      webSources.push({
        ...item,
        id: `web-dr-${webSources.length + 1}`
      })
    }
  }
  webSources = rankResearchSources(webSources, question, maxWebSources).map((source, i) => ({ ...source, id: `web-dr-${i + 1}` }))
  if (!webSources.length) notices.push('A busca não encontrou fontes web utilizáveis. Não foi possível confirmar a pesquisa na internet.')

  // Deep-read top web articles with fallback to next candidates when a page fails to load
  const readableCandidates = webSources.filter((s) => Boolean(s.url))
  let pagesRead = 0
  let failedReads = 0
  if (readableCandidates.length > 0 && !signal.aborted) {
    await onProgress?.({
      phase: 'reading',
      detail: `Lendo conteúdo detalhado de até ${Math.min(maxPagesToRead, readableCandidates.length)} fontes principais…`,
      queries,
      sourcesCount: attachedSources.length + localRag.length + webSources.length
    })

    const fetchFn = webOptions?.fetchFn
    let cursor = 0
    while (pagesRead < maxPagesToRead && cursor < readableCandidates.length && !signal.aborted) {
      const needed = maxPagesToRead - pagesRead
      const batch = readableCandidates.slice(cursor, cursor + Math.min(needed, 3))
      cursor += batch.length
      const results = await Promise.all(
        batch.map((s) => fetchReadablePage(s.url!, signal, fetchFn, maxExcerptChars, question))
      )
      for (let i = 0; i < batch.length; i++) {
        const page = results[i]
        if (page) {
          batch[i].snippet = page.excerpt
          if (page.title && batch[i].title.startsWith('Site informado: ')) batch[i].title = page.title
          pagesRead++
        } else {
          failedReads++
        }
        batch[i].web = { readStatus: page ? 'page' : 'snippet', retrievedAt: new Date().toISOString() }
      }
    }
  }

  signal.throwIfAborted()
  if (webSources.length && !pagesRead) {
    notices.push('As páginas não puderam ser lidas; há apenas resumos do buscador. Confira os links antes de usar a resposta.')
  } else if (failedReads > 0) {
    notices.push(`${failedReads} página(s) não puderam ser lidas e ficaram apenas com o resumo do buscador.`)
  }
  const available = Math.max(0, (params.contextBudget ?? 18000) - attachedSources.reduce((sum, s) => sum + s.snippet.length + 200, 0))
  const fittedLocal = fitResearchContext(localRag, available * (webSources.length ? 0.25 : 1), question)
  if (fittedLocal.length < localRag.length) notices.push(`${localRag.length - fittedLocal.length} nota(s) ficaram fora do contexto por limite do modelo.`)
  const fittedWeb = fitResearchContext(webSources.map(source => ({ ...source, web: source.web || { readStatus: 'snippet' as const, retrievedAt: new Date().toISOString() } })),
    Math.max(0, available - fittedLocal.reduce((sum, s) => sum + s.snippet.length + s.title.length + 200, 0)), question)
  if (fittedWeb.length < webSources.length) notices.push(`${webSources.length - fittedWeb.length} fonte(s) ficaram fora do contexto por limite do modelo.`)
  const allSources = [...attachedSources, ...fittedLocal, ...fittedWeb]
  await onProgress?.({
    phase: 'synthesizing',
    detail: `Sintetizando com ${allSources.length} fontes; trechos extraídos de ${pagesRead} páginas. ${notices.join(' ')}`,
    queries,
    sourcesCount: allSources.length,
    pagesRead
  })

  return {
    sources: allSources,
    queries,
    pagesRead,
    notices
  }
}
