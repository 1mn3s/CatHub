import { createHunspellFromStrings } from 'hunspell-wasm'
import ptAff from '@dictionary-pt/index.aff?raw'
import ptDic from '@dictionary-pt/index.dic?raw'
import enAff from '@dictionary-en/index.aff?raw'
import enDic from '@dictionary-en/index.dic?raw'
import { createBilingualSpelling } from './spelling'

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
self.onmessage = async ({ data }: MessageEvent<{
  id: number; kind: 'check' | 'suggest'; words: string[]
}>) => {
  const spelling = await ready
  if (!spelling) {
    self.postMessage({ id: data.id, kind: 'error', words: [] })
    return
  }
  self.postMessage({
    id: data.id,
    kind: data.kind,
    words: data.kind === 'check'
      ? data.words.filter(word => !spelling.correct(word))
      : spelling.suggest(data.words[0])
  })
}
