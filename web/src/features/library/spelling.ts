export type SpellingDictionary = {
  correct: (word: string) => boolean
  suggest: (word: string) => string[]
}

export function createBilingualSpelling(dictionaries: SpellingDictionary[]) {
  const cache = new Map<string, boolean>()
  return {
    correct(word: string) {
      const normalized = word.normalize('NFC').replaceAll('’', "'")
      const cached = cache.get(normalized)
      if (cached !== undefined) return cached
      const correct = dictionaries.some(dictionary => dictionary.correct(normalized))
      if (cache.size >= 20000) cache.clear()
      cache.set(normalized, correct)
      return correct
    },
    suggest(word: string) {
      if (word.length > 40) return []
      return [...new Set(dictionaries.flatMap(dictionary =>
        dictionary.suggest(word.normalize('NFC').replaceAll('’', "'")).slice(0, 4)
      ))].slice(0, 8)
    }
  }
}

export function spellingWords(text: string) {
  const excluded = [...text.matchAll(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.\w+/g)]
  return [...text.matchAll(/\p{L}[\p{L}\p{M}]*(?:['’\-]\p{L}[\p{L}\p{M}]*)*/gu)]
    .filter(match => match[0].length > 1 && match[0].length <= 64 &&
      !excluded.some(skip => match.index >= skip.index && match.index < skip.index + skip[0].length))
    .map(match => ({ word: match[0], offset: match.index }))
}
