export type SpellingDictionary = {
  correct: (word: string) => boolean
  suggest: (word: string) => string[]
}

export const PERSONAL_DICTIONARY_KEY = 'cathub.spelling.dictionary.v1'
export const SPELLING_DICTIONARY_EVENT = 'cathub:spelling-dictionary-changed'

const MAX_CACHE_ENTRIES = 50_000
const CACHE_EVICT_BATCH = 5_000

export function normalizeSpellingWord(word: string) {
  return word.normalize('NFC').replaceAll('’', "'")
}

export function createBilingualSpelling(
  dictionaries: SpellingDictionary[],
  customWords?: Iterable<string>
) {
  const cache = new Map<string, boolean>()
  const custom = new Set<string>()
  const addCustom = (word: string) => {
    const normalized = normalizeSpellingWord(word).trim()
    if (!normalized) return
    custom.add(normalized)
    custom.add(normalized.toLocaleLowerCase())
    cache.delete(normalized)
  }
  if (customWords) {
    for (const word of customWords) addCustom(word)
  }
  return {
    addWord: addCustom,
    hasCustomWord(word: string) {
      const normalized = normalizeSpellingWord(word)
      return custom.has(normalized) || custom.has(normalized.toLocaleLowerCase())
    },
    correct(word: string) {
      const normalized = normalizeSpellingWord(word)
      if (custom.has(normalized) || custom.has(normalized.toLocaleLowerCase())) return true
      const cached = cache.get(normalized)
      if (cached !== undefined) {
        // LRU refresh so frequently used words stay hot on very large documents.
        cache.delete(normalized)
        cache.set(normalized, cached)
        return cached
      }
      const correct = dictionaries.some(dictionary => dictionary.correct(normalized))
      if (cache.size >= MAX_CACHE_ENTRIES) {
        let evicted = 0
        for (const key of cache.keys()) {
          cache.delete(key)
          if (++evicted >= CACHE_EVICT_BATCH) break
        }
      }
      cache.set(normalized, correct)
      return correct
    },
    suggest(word: string) {
      if (word.length > 40) return []
      const normalized = normalizeSpellingWord(word)
      return [...new Set(dictionaries.flatMap(dictionary =>
        dictionary.suggest(normalized).slice(0, 4)
      ))].slice(0, 8)
    }
  }
}

export function readPersonalDictionary(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PERSONAL_DICTIONARY_KEY) || '[]')
    if (!Array.isArray(raw)) return []
    const out: string[] = []
    const seen = new Set<string>()
    for (const item of raw) {
      if (typeof item !== 'string') continue
      const normalized = normalizeSpellingWord(item).trim()
      if (!normalized || normalized.length > 64) continue
      const key = normalized.toLocaleLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(normalized)
    }
    return out
  } catch {
    return []
  }
}

export function addPersonalDictionaryWord(word: string): string[] {
  const normalized = normalizeSpellingWord(word).trim()
  const list = readPersonalDictionary()
  if (!normalized || normalized.length > 64) return list
  const key = normalized.toLocaleLowerCase()
  if (!list.some(entry => entry.toLocaleLowerCase() === key)) {
    list.push(normalized)
    try {
      localStorage.setItem(PERSONAL_DICTIONARY_KEY, JSON.stringify(list))
      window.dispatchEvent(new CustomEvent(SPELLING_DICTIONARY_EVENT, { detail: list }))
    } catch {
      /* optional */
    }
  }
  return list
}

export function clearPersonalDictionary(): void {
  try {
    localStorage.removeItem(PERSONAL_DICTIONARY_KEY)
    window.dispatchEvent(new CustomEvent(SPELLING_DICTIONARY_EVENT, { detail: [] }))
  } catch {
    /* optional */
  }
}

export function isSpellcheckEnabled(): boolean {
  try {
    const raw = JSON.parse(localStorage.getItem('cathub.editor.v1') || 'null')
    return raw?.spellcheck !== false
  } catch {
    return true
  }
}

export function spellingWords(text: string) {
  const exclusions = text.matchAll(text.includes('@')
    ? /https?:\/\/\S+|(?<![\w.+-])[\w.+-]+@[\w.-]+\.\w+/g
    : /https?:\/\/\S+/g)
  let skip = exclusions.next().value
  const words: Array<{ word: string; offset: number }> = []
  for (const match of text.matchAll(/\p{L}[\p{L}\p{M}]*(?:['’\-]\p{L}[\p{L}\p{M}]*)*/gu)) {
    const word = match[0], offset = match.index
    if (word.length < 2 || word.length > 64) continue
    while (skip && offset >= skip.index + skip[0].length) skip = exclusions.next().value
    if (!skip || offset < skip.index) words.push({ word, offset })
  }
  return words
}
