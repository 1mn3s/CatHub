export type GrammarMatch = {
  message: string
  shortMessage: string
  offset: number
  length: number
  word: string
  replacements: string[]
  ruleId: string
  category: string
}

export function parseLanguageToolResponse(text: string, jsonText: string): GrammarMatch[] {
  const data = JSON.parse(jsonText) as {
    matches?: Array<{
      message?: string
      shortMessage?: string
      offset?: number
      length?: number
      replacements?: Array<{ value: string }>
      rule?: { id?: string; category?: { name?: string } }
    }>
  }
  return (data.matches ?? []).map((m) => {
    const offset = m.offset ?? 0
    const length = m.length ?? 0
    return {
      message: m.message || '',
      shortMessage: m.shortMessage || 'Sugestão',
      offset,
      length,
      word: text.slice(offset, offset + length),
      replacements: (m.replacements ?? []).slice(0, 5).map((r) => r.value),
      ruleId: m.rule?.id || 'LT',
      category: m.rule?.category?.name || 'Gramática'
    }
  })
}

export function parseHunspellDic(rawDicText: string): Set<string> {
  const words = new Set<string>()
  const lines = rawDicText.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line || (i === 0 && /^\d+$/.test(line))) continue
    const base = line.split('/')[0].split('\t')[0].trim().toLowerCase()
    if (base.length >= 2) words.add(base)
  }
  return words
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const temp = prev[j]
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + cost)
      diag = temp
    }
  }
  return prev[b.length]
}

export function checkOfflineSpelling(text: string, dictionary: Set<string>): GrammarMatch[] {
  const matches: GrammarMatch[] = []
  const wordRegex = /[\p{L}]{3,}/gu
  let m: RegExpExecArray | null
  const dictSample = dictionary.size <= 30_000 ? Array.from(dictionary) : Array.from(dictionary).slice(0, 30_000)

  while ((m = wordRegex.exec(text)) !== null) {
    const raw = m[0]
    const lower = raw.toLowerCase()
    if (dictionary.has(lower)) continue
    const suggestions: Array<{ word: string; dist: number }> = []
    for (const cand of dictSample) {
      if (Math.abs(cand.length - lower.length) > 2) continue
      const d = levenshteinDistance(lower, cand)
      if (d <= 2) suggestions.push({ word: cand, dist: d })
      if (suggestions.length >= 12) break
    }
    suggestions.sort((x, y) => x.dist - y.dist)
    matches.push({
      message: `Palavra "${raw}" não encontrada no dicionário Hunspell local.`,
      shortMessage: 'Ortografia (Hunspell)',
      offset: m.index,
      length: raw.length,
      word: raw,
      replacements: suggestions.slice(0, 5).map((s) => s.word),
      ruleId: 'HUNSPELL_LOCAL',
      category: 'Ortografia Offline'
    })
    if (matches.length >= 40) break
  }
  return matches
}

export function applyGrammarReplacement(text: string, match: GrammarMatch, replacement: string): string {
  return text.slice(0, match.offset) + replacement + text.slice(match.offset + match.length)
}
