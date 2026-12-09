import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHunspellFromStrings } from 'hunspell-wasm'
import pt from 'dictionary-pt'
import en from 'dictionary-en'
import { createBilingualSpelling, spellingWords, type SpellingDictionary } from './spelling'

const decoder = new TextDecoder()
const dictionaries: SpellingDictionary[] = []
for (const dictionary of [pt, en]) {
  const hunspell = await createHunspellFromStrings(decoder.decode(dictionary.aff), decoder.decode(dictionary.dic))
  dictionaries.push({
    correct: (word: string) => hunspell.testSpelling(word),
    suggest: (word: string) => hunspell.getSpellingSuggestions(word)
  })
}
const spelling = createBilingualSpelling(dictionaries)

test('accepts Portuguese and English together, including the study table', () => {
  const text = 'Estruturas gramaticais Fórmula Exemplo Simple Present subject base verb What do you study Where did you travel Modal Verbs Who works here Who called you Expressões úteis Tradução Você concorda'
  for (const { word } of spellingWords(text)) assert.equal(spelling.correct(word), true, word)
  for (const word of ["don't", 'doesn’t', 'português', 'inglês', 'correção']) {
    assert.equal(spelling.correct(word), true, word)
  }
})

test('still flags mistakes and suggests corrections in both languages', () => {
  assert.equal(spelling.correct('studdy'), false)
  assert.equal(spelling.correct('portugês'), false)
  assert.ok(spelling.suggest('studdy').includes('study'))
  assert.ok(spelling.suggest('portugês').includes('português'))
})

test('keeps accents, contractions and offsets; excludes URLs and email', () => {
  const text = "😀 Você doesn’t https://example.com lucas@example.com"
  assert.deepEqual(spellingWords(text), [
    { word: 'Você', offset: 3 }, { word: 'doesn’t', offset: 8 }
  ])
})

test('accepts personal dictionary words case-insensitively without affecting other mistakes', () => {
  const withCustom = createBilingualSpelling(dictionaries, ['CatHub'])
  assert.equal(withCustom.correct('CatHub'), true)
  assert.equal(withCustom.correct('cathub'), true)
  assert.equal(withCustom.correct('studdy'), false)
  withCustom.addWord('ProseMirror')
  assert.equal(withCustom.correct('ProseMirror'), true)
  assert.equal(withCustom.hasCustomWord('prosemirror'), true)
})
