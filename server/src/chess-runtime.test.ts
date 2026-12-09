import test from 'node:test'
import assert from 'node:assert/strict'
import { extractLegalChessMove } from './modules/plugin-runtime/chess.js'

const LEGAL = [
  { uci: 'e2e4', san: 'e4' },
  { uci: 'g1f3', san: 'Nf3' },
  { uci: 'e1g1', san: 'O-O' }
]

test('extractLegalChessMove parses strict JSON with SAN or UCI', () => {
  const res1 = extractLegalChessMove('{"move":"Nf3","reason":"Desenvolve o cavalo controlando o centro."}', LEGAL)
  assert.equal(res1.move?.uci, 'g1f3')
  assert.match(res1.reason, /Desenvolve/)

  const res2 = extractLegalChessMove('```json\n{"move":"e2e4","reason":"Controla d5."}\n```', LEGAL)
  assert.equal(res2.move?.san, 'e4')
})

test('extractLegalChessMove handles castling normalization and rejects illegal moves', () => {
  const resCastle = extractLegalChessMove('{"move":"0-0","reason":"Protege o rei."}', LEGAL)
  assert.equal(resCastle.move?.uci, 'e1g1')

  const resIllegal = extractLegalChessMove('{"move":"Qh5","reason":"Ilegal."}', LEGAL)
  assert.equal(resIllegal.move, null)
})
