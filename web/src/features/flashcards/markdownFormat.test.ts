import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  STANDARD_FLASHCARDS_TEMPLATE,
  exportFlashcardsToMarkdown,
  parseFlashcardsMarkdown
} from './markdownFormat.ts'

test('parseFlashcardsMarkdown interpreta todos os formatos padrão e múltiplos baralhos', () => {
  const result = parseFlashcardsMarkdown(STANDARD_FLASHCARDS_TEMPLATE)
  assert.deepEqual(result.decks, ['Redes de Computadores', 'Estruturas de Dados'])
  assert.equal(result.cards.length, 5)
  assert.equal(result.cards[0].cardType, 'basic')
  assert.equal(result.cards[0].deck, 'Redes de Computadores')
  assert.match(result.cards[0].back, /Camada 3/)

  assert.equal(result.cards[2].cardType, 'cloze')
  assert.match(result.cards[2].front, /\{\{c1::OSPF\}\}/)
  assert.match(result.cards[2].back, /link-state/)

  assert.equal(result.cards[3].deck, 'Estruturas de Dados')
  assert.equal(result.cards[3].front, 'Busca binária')
  assert.match(result.cards[3].back, /O\(log n\)/)

  assert.equal(result.cards[4].front, 'Quando usar tabela hash?')
  assert.match(result.cards[4].back, /O\(1\)/)
})

test('parseFlashcardsMarkdown suporta frontmatter, P:/R:, separador ?, C: com ==destaque== e round-trip', () => {
  const md = [
    '---',
    'deck: Biologia',
    '---',
    '',
    'P: Qual organela produz ATP?',
    'R: Mitocôndria.',
    '',
    'Qual o pigmento da fotossíntese?',
    '?',
    'Clorofila.',
    '',
    'C: A síntese proteica ocorre nos ==ribossomos==.',
    'Extra: Presentes no retículo rugoso.'
  ].join('\n')

  const parsed = parseFlashcardsMarkdown(md)
  assert.equal(parsed.cards.length, 3)
  assert.deepEqual(parsed.decks, ['Biologia'])
  assert.equal(parsed.cards[0].front, 'Qual organela produz ATP?')
  assert.equal(parsed.cards[0].back, 'Mitocôndria.')
  assert.equal(parsed.cards[1].front, 'Qual o pigmento da fotossíntese?')
  assert.equal(parsed.cards[1].back, 'Clorofila.')
  assert.equal(parsed.cards[2].cardType, 'cloze')
  assert.equal(parsed.cards[2].front, 'A síntese proteica ocorre nos {{c1::ribossomos}}.')
  assert.equal(parsed.cards[2].back, 'Presentes no retículo rugoso.')

  const exported = exportFlashcardsToMarkdown(parsed.cards)
  const reparsed = parseFlashcardsMarkdown(exported)
  assert.deepEqual(reparsed.cards, parsed.cards)
})
