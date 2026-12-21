import { createHunspellFromStrings } from 'hunspell-wasm'
import ptAff from '@dictionary-pt/index.aff?raw'
import ptDic from '@dictionary-pt/index.dic?raw'
import enAff from '@dictionary-en/index.aff?raw'
import enDic from '@dictionary-en/index.dic?raw'
import { createBilingualSpelling, spellingWords } from './spelling'

const ready = (async () => {
  const dictionaries = []
  for (const [aff, dic] of [[ptAff, ptDic], [enAff, enDic]]) {
    const dictionary = await createHunspellFromStrings(aff, dic)
    dictionaries.push({
      correct: (word: string) => dictionary.testSpelling(word),
      suggest: (word: string) => dictionary.getSpellingSuggestions(word)
    })
  }
  return createBilingualSpelling(dictionaries)
})().catch(() => null)

type Request = { id: number } & ({ kind: 'check'; texts: string[] } | { kind: 'suggest'; word: string })
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const spelling = await ready
  if (!spelling) {
    self.postMessage({ id: data.id, kind: 'error' })
    return
  }
  if (data.kind === 'suggest') {
    self.postMessage({ id: data.id, kind: data.kind, words: spelling.suggest(data.word) })
    return
  }
  // Keep tokenization and temporary occurrences off the UI thread. Only return mistakes.
  const wrong = new Map<string, boolean>()
  const hits = data.texts.map(text => spellingWords(text).filter(({ word }) => {
    if (!wrong.has(word)) wrong.set(word, !spelling.correct(word))
    return wrong.get(word)
  }))
  self.postMessage({ id: data.id, kind: data.kind, hits })
}
