import type { ChatSource } from './types.js'

const stop = new Set((
  'como qual quais para sobre uma por que são dos das nos nas quero saber pesquise pesquisa explique favor gostaria sites fontes ' +
  'the and for with from that this how what why when where are was were about into your have has can will not but all more'
).split(' '))

export const foldResearch = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasWholeTerm(foldedText: string, term: string) {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'u').test(foldedText)
}

function quotedPhrases(query: string) {
  return [...query.matchAll(/"([^"\n]{3,80})"/g)].map(m => foldResearch(m[1].trim())).filter(Boolean)
}

export function researchTerms(query: string) {
  return [...new Set((foldResearch(query).match(/[\p{L}\p{N}][\p{L}\p{N}_.+-]{2,}/gu) || []).filter(term => !stop.has(term)))].slice(0, 24)
}

export function normalizedResearchUrl(raw: string) {
  const url = new URL(raw)
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, '')
  url.pathname = url.pathname.replace(/\/+$/, '') || '/'
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|igshid$|si$|ref$)/i.test(key)) url.searchParams.delete(key)
  }
  url.searchParams.sort()
  return url.toString().replace(/\/$/, '')
}

export function rankResearchSources(sources: ChatSource[], query: string, limit = 8): ChatSource[] {
  const terms = researchTerms(query), phrases = quotedPhrases(query), seen = new Set<string>()
  const ranked = sources.flatMap((source, index) => {
    if (!source.url) return []
    let key: string, host: string
    try { key = normalizedResearchUrl(source.url); host = new URL(key).hostname } catch { return [] }
    if (seen.has(key)) return []
    seen.add(key)
    const title = foldResearch(source.title), excerpt = foldResearch(source.snippet)
    const termScore = terms.reduce((sum, term) => sum + (hasWholeTerm(title, term) ? 5 : 0) + (hasWholeTerm(excerpt, term) ? 2 : 0), 0)
    const phraseScore = phrases.reduce((sum, phrase) => sum + (title.includes(phrase) ? 8 : 0) + (excerpt.includes(phrase) ? 4 : 0), 0)
    // A small tie-breaker, not a claim that institutional domains guarantee accuracy.
    const primary = /(?:^|\.)(?:gov|edu)(?:\.|$)|^(?:docs|developer|developers|documentation)\./.test(host) ? 1 : 0
    return [{ source, host, score: termScore + phraseScore + primary + (query.includes(source.url) ? 100 : 0) - index * 0.015 }]
  }).sort((a, b) => b.score - a.score)
  const chosen: typeof ranked = [], count = new Map<string, number>()
  for (const item of ranked) {
    if ((count.get(item.host) || 0) >= 2 || chosen.length >= limit) continue
    chosen.push(item); count.set(item.host, (count.get(item.host) || 0) + 1)
  }
  for (const item of ranked) if (chosen.length < limit && !chosen.includes(item)) chosen.push(item)
  return chosen.map(item => item.source)
}

function trimToWordBoundaries(text: string, start: number, maxLength: number) {
  let from = Math.max(0, start)
  let to = Math.min(text.length, from + maxLength)
  if (from > 0 && /[\p{L}\p{N}]/u.test(text[from - 1] || '')) {
    const nextSpace = text.indexOf(' ', from)
    if (nextSpace > from && nextSpace - from < 32 && to - nextSpace >= 60) from = nextSpace + 1
  }
  if (to < text.length && /[\p{L}\p{N}]/u.test(text[to] || '')) {
    const prevSpace = text.lastIndexOf(' ', to)
    if (prevSpace > from + 60) to = prevSpace
  }
  return text.slice(from, to).trim()
}

/** Select relevant passages across the page, not just its introduction. */
export function relevantPagePassages(text: string, query: string, budget: number) {
  if (text.length <= budget) return text
  const terms = researchTerms(query), phrases = quotedPhrases(query)
  const passages: Array<{ text: string; line: number; offset: number; end: number; position: number; score: number }> = []
  const lines = text.split(/\n+/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line || /^(?:aceitar|accept|cookies?|assine|subscribe|menu|login|publicidade)\b/i.test(line)) continue
    for (let start = 0; start < line.length; start += 650) {
      const piece = line.slice(start, start + 800), folded = foldResearch(piece)
      const score = terms.reduce((sum, term) => sum + (hasWholeTerm(folded, term) ? 1 : 0), 0) +
        phrases.reduce((sum, phrase) => sum + (folded.includes(phrase) ? 3 : 0), 0)
      passages.push({ text: piece, line: i, offset: start, end: start + piece.length, position: i * 100000 + start, score })
    }
  }
  const selected: typeof passages = []
  let remaining = budget
  for (const passage of passages.sort((a, b) => b.score - a.score || a.position - b.position)) {
    if (remaining < 100) break
    if (selected.some(item => item.line === passage.line && passage.offset < item.end && passage.end > item.offset)) continue
    const size = Math.max(0, remaining - 3), folded = foldResearch(passage.text)
    const anchor = [...phrases, ...terms].map(term => folded.indexOf(term)).find(position => position >= 0) || 0
    const start = Math.max(0, Math.min(anchor - Math.floor(size / 3), passage.text.length - size))
    const excerpt = trimToWordBoundaries(passage.text, start, size) || passage.text.slice(start, start + size)
    selected.push({ ...passage, text: excerpt }); remaining -= excerpt.length + 3
  }
  return selected.sort((a, b) => a.position - b.position).map(passage => passage.text).join('\n…\n').slice(0, budget)
}

export function fitResearchContext(sources: ChatSource[], budget: number, query: string) {
  let remaining = Math.max(0, budget)
  const result: ChatSource[] = []
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i], overhead = source.title.length + (source.url?.length || 0) + 180
    const share = Math.min(2400, Math.floor(remaining / Math.min(sources.length - i, 3)) - overhead)
    if (share < 120) continue
    const snippet = relevantPagePassages(source.snippet, query, share)
    remaining -= snippet.length + overhead
    result.push({ ...source, snippet })
  }
  return result
}

/** Check whether external Markdown links emitted by the model match consulted web sources. */
export function verifyWebResearchLinks(text: string, sources: ChatSource[]): { unverifiedUrls: string[] } {
  const allowed = new Set<string>()
  for (const source of sources) {
    if (!source.url) continue
    try { allowed.add(normalizedResearchUrl(source.url)) } catch { /* ignore invalid */ }
  }
  const unverified = new Set<string>()
  for (const match of text.matchAll(/\[[^\]\n]*\]\((https?:\/\/[^\s)]+)\)/gi)) {
    const raw = match[1].replace(/[.,;!?]+$/, '')
    try {
      const normalized = normalizedResearchUrl(raw)
      if (!allowed.has(normalized)) unverified.add(raw)
    } catch {
      unverified.add(raw)
    }
  }
  return { unverifiedUrls: [...unverified] }
}
