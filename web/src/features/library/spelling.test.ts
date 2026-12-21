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

test('prioriza cursor e região visível, reaproveita blocos imutáveis e desloca erros', async () => {
  const { Schema } = await import('@tiptap/pm/model')
  const { collectSpellingBlocks, spellingText } = await import('./spellingBlocks')
  const schema = new Schema({
    nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} },
    marks: { bold: {}, link: {}, code: { code: true } }
  })
  const para = (text: string) => schema.node('paragraph', null, schema.text(text))
  const first = para('A'), second = para('erro'), third = para('C'), fourth = para('D')
  const doc = schema.node('doc', null, [first, second, third, fourth])
  const checked = new WeakMap()
  const initial = collectSpellingBlocks(doc, checked, 13, { from: 4, to: 6 }, () => assert.fail())
  assert.deepEqual(initial.map(b => b.node), [fourth, second, first, third])
  for (const { node } of initial) checked.set(node, [])
  checked.set(second, [{ offset: 0, word: 'erro' }])
  const edited = para('mais longo')
  const next = schema.node('doc', null, [edited, second, third, fourth])
  const positions: number[] = []
  const changed = collectSpellingBlocks(next, checked, 1, null, pos => positions.push(pos))
  assert.deepEqual(positions, [edited.nodeSize])
  assert.deepEqual(changed.map(b => b.node), [edited])
  const marked = schema.node('paragraph', null, [
    schema.text('stu', [schema.mark('bold')]), schema.text('dy'),
    schema.text('link', [schema.mark('link')]), schema.text('😀', [schema.mark('code')]),
    schema.text('portugês')
  ])
  assert.equal(spellingText(marked), 'study      portugês')
})

test('ignora URLs e e-mails intercalados sem deslocar as palavras seguintes', () => {
  const text = 'abc@teste.com https://example.org/word texto a.b+e@teste.com fim'
  assert.deepEqual(spellingWords(text), ['texto', 'fim'].map(word => ({ word, offset: text.indexOf(word) })))
})
