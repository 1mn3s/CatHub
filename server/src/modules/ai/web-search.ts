import type { ChatSource } from './types.js'
import { APP_VERSION } from '../../version.js'
import { isSafePublicUrl } from './public-page.js'
import { rankResearchSources } from './research-ranking.js'

export type WebSearchOptions = {
  maxResults?: number
  searxngUrl?: string
  fetchFn?: typeof fetch
  ddgEndpoint?: string
  wikiEndpoint?: string
}

const DEFAULT_DDG_HTML = 'https://html.duckduckgo.com/html/'
const DEFAULT_WIKI_PT = 'https://pt.wikipedia.org/w/api.php'
const DEFAULT_WIKI_EN = 'https://en.wikipedia.org/w/api.php'

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code)
      return Number.isFinite(n) ? String.fromCharCode(n) : ''
    })
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

export function sanitizeExternalUrl(raw: string): string | null {
  let candidate = raw.trim()
  if (!candidate) return null
  // Unwrap DuckDuckGo redirect links: //duckduckgo.com/l/?uddg=https%3A%2F%2F...
  if (candidate.startsWith('//')) candidate = `https:${candidate}`
  try {
    const parsed = new URL(candidate)
    if (
      (parsed.hostname === 'duckduckgo.com' || parsed.hostname.endsWith('.duckduckgo.com')) &&
      parsed.pathname.startsWith('/l/')
    ) {
      const target = parsed.searchParams.get('uddg')
      if (target) candidate = target
    }
    const finalUrl = new URL(candidate)
    if (!isSafePublicUrl(finalUrl.toString())) return null
    return finalUrl.toString()
  } catch {
    return null
  }
}

export function parseDuckDuckGoHtml(html: string, limit = 5): ChatSource[] {
  const results: ChatSource[] = []
  const seen = new Set<string>()
  const linkRe =
    /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  const snippetRe =
    /<(?:a|div|span)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/gi

  const links: Array<{ url: string; title: string; index: number }> = []
  let m: RegExpExecArray | null
  while ((m = linkRe.exec(html)) !== null) {
    const url = sanitizeExternalUrl(decodeEntities(m[1]))
    const title = stripTags(m[2]).slice(0, 140)
    if (url && title && !seen.has(url)) {
      seen.add(url)
      links.push({ url, title, index: m.index })
    }
  }

  const snippets: Array<{ text: string; index: number }> = []
  while ((m = snippetRe.exec(html)) !== null) {
    snippets.push({ text: stripTags(m[1]).slice(0, 480), index: m.index })
  }

  for (let i = 0; i < links.length && results.length < limit; i++) {
    const item = links[i]
    const nextIdx = links[i + 1]?.index ?? Infinity
    const matchedSnippet = snippets.find((s) => s.index > item.index && s.index < nextIdx)
    results.push({
      id: `web-${results.length + 1}`,
      title: item.title,
      snippet: matchedSnippet?.text || item.title,
      origin: 'web',
      url: item.url
    })
  }
  return results
}

async function searchSearXNG(
  baseUrl: string,
  query: string,
  limit: number,
  signal: AbortSignal,
  fetchFn: typeof fetch
): Promise<ChatSource[]> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '')
  const url = `${cleanBase}/search?q=${encodeURIComponent(query)}&format=json&language=pt-BR`
  const res = await fetchFn(url, {
    signal,
    headers: { accept: 'application/json', 'user-agent': `CatHub/${APP_VERSION} (Local Study Hub)` }
  })
  if (!res.ok) return []
  const data = (await res.json().catch(() => null)) as {
    results?: Array<{ title?: string; url?: string; content?: string }>
  } | null
  if (!Array.isArray(data?.results)) return []
  const out: ChatSource[] = []
  const seen = new Set<string>()
  for (const row of data.results) {
    if (out.length >= limit) break
    const safeUrl = typeof row.url === 'string' ? sanitizeExternalUrl(row.url) : null
    const title = typeof row.title === 'string' ? stripTags(row.title).slice(0, 140) : ''
    if (!safeUrl || !title || seen.has(safeUrl)) continue
    seen.add(safeUrl)
    out.push({
      id: `web-${out.length + 1}`,
      title,
      snippet: typeof row.content === 'string' ? stripTags(row.content).slice(0, 480) : title,
      origin: 'web',
      url: safeUrl
    })
  }
  return out
}

async function searchDuckDuckGo(
  query: string,
  limit: number,
  signal: AbortSignal,
  fetchFn: typeof fetch,
  endpoint = DEFAULT_DDG_HTML
): Promise<ChatSource[]> {
  const url = `${endpoint}?q=${encodeURIComponent(query)}&kl=br-pt`
  const res = await fetchFn(url, {
    signal,
    headers: {
      accept: 'text/html,application/xhtml+xml',
      'accept-language': 'pt-BR,pt;q=0.9,en;q=0.7',
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    }
  })
  if (!res.ok) return []
  const html = (await res.text()).slice(0, 512_000)
  return parseDuckDuckGoHtml(html, limit)
}

async function searchWikipedia(
  query: string,
  limit: number,
  signal: AbortSignal,
  fetchFn: typeof fetch,
  endpoint = DEFAULT_WIKI_PT
): Promise<ChatSource[]> {
  const url = `${endpoint}?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&utf8=1&format=json`
  const res = await fetchFn(url, {
    signal,
    headers: { accept: 'application/json', 'user-agent': `CatHub/${APP_VERSION} (Local Study Hub)` }
  })
  if (!res.ok) return []
  const data = (await res.json().catch(() => null)) as {
    query?: { search?: Array<{ title?: string; snippet?: string; pageid?: number }> }
  } | null
  const hits = data?.query?.search || []
  const baseWikiOrigin = new URL(endpoint).origin
  return hits.slice(0, limit).flatMap((hit, idx) => {
    const title = typeof hit.title === 'string' ? hit.title.trim() : ''
    if (!title) return []
    const pageUrl = `${baseWikiOrigin}/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`
    return [
      {
        id: `web-wiki-${idx + 1}`,
        title: `${title} — Wikipédia`,
        snippet: typeof hit.snippet === 'string' ? stripTags(hit.snippet).slice(0, 480) : title,
        origin: 'web' as const,
        url: pageUrl
      }
    ]
  })
}

export async function searchWebForAi(
  rawQuery: string,
  signal: AbortSignal,
  options: WebSearchOptions = {}
): Promise<ChatSource[]> {
  const query = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 240)
  if (!query) return []

  const limit = Math.max(1, Math.min(options.maxResults ?? 5, 8))
  const fetchFn = options.fetchFn || fetch
  const searxngUrl = options.searxngUrl || process.env.CATSTUDY_SEARXNG_URL || ''
  const sites = [...query.matchAll(/\bsite:([a-z0-9.-]+)/gi)].map(match => match[1].toLowerCase())
  const scoped = (sources: ChatSource[]) => sources.filter(source => {
    if (!sites.length) return true
    try {
      const host = source.url ? new URL(source.url).hostname.toLowerCase() : ''
      return sites.some(site => host === site || host.endsWith('.' + site))
    } catch { return false }
  })
  const deadline = AbortSignal.timeout(12000)
  const combined = AbortSignal.any([signal, deadline])

  try {
    if (searxngUrl) {
      const searx = await searchSearXNG(searxngUrl, query, limit, AbortSignal.any([combined, AbortSignal.timeout(3500)]), fetchFn).catch(() => [])
      if (scoped(searx).length > 0) return rankResearchSources(scoped(searx), query, limit)
    }

    const ddg = await searchDuckDuckGo(query, limit, AbortSignal.any([combined, AbortSignal.timeout(5000)]), fetchFn, options.ddgEndpoint).catch(
      () => []
    )
    if (scoped(ddg).length >= 2) return rankResearchSources(scoped(ddg), query, limit)

    let wiki = await searchWikipedia(
      query,
      Math.max(1, limit - ddg.length),
      AbortSignal.any([combined, AbortSignal.timeout(3000)]),
      fetchFn,
      options.wikiEndpoint
    ).catch(() => [])
    if (!wiki.length && !options.wikiEndpoint) {
      wiki = await searchWikipedia(
        query,
        Math.max(1, limit - ddg.length),
        AbortSignal.any([combined, AbortSignal.timeout(3000)]),
        fetchFn,
        DEFAULT_WIKI_EN
      ).catch(() => [])
    }

    const merged = [...ddg]
    const seenUrls = new Set(merged.map((m) => m.url))
    for (const w of wiki) {
      if (merged.length >= limit) break
      if (w.url && seenUrls.has(w.url)) continue
      merged.push({ ...w, id: `web-${merged.length + 1}` })
    }
    signal.throwIfAborted()
    return rankResearchSources(scoped(merged), query, limit)
  } catch {
    signal.throwIfAborted()
    return []
  }
}
