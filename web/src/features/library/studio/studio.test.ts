import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { evaluateCell, colIndexToLetter } from './SpreadsheetBlock'
import {
  STUDIO_LANGUAGES,
  defaultSourceForStudio,
  isStudioLanguage,
  MERMAID_TEMPLATES
} from './types'

describe('Studio blocks', () => {
  it('provides valid default JSON for every studio language', () => {
    for (const lang of STUDIO_LANGUAGES) {
      assert.equal(isStudioLanguage(lang), true)
      const raw = defaultSourceForStudio(lang)
      const parsed = JSON.parse(raw)
      assert.equal(typeof parsed, 'object')
      assert.ok(parsed.title)
    }
    assert.equal(isStudioLanguage('javascript'), false)
    assert.ok(MERMAID_TEMPLATES.length >= 4)
  })

  it('converts spreadsheet column indices to letters', () => {
    assert.equal(colIndexToLetter(0), 'A')
    assert.equal(colIndexToLetter(25), 'Z')
    assert.equal(colIndexToLetter(26), 'AA')
  })

  it('evaluates spreadsheet formulas safely', () => {
    const cells: Record<string, string> = {
      A1: '10',
      A2: '20',
      A3: '30',
      B1: '=SUM(A1:A3)',
      B2: '=AVG(A1:A3)',
      B3: '=MIN(A1:A3) + MAX(A1:A3)',
      B4: '=COUNT(A1:A3)',
      C1: '=A1*2 + 5',
      D1: '=D2',
      D2: '=D1'
    }
    assert.equal(evaluateCell('B1', cells), '60')
    assert.equal(evaluateCell('B2', cells), '20')
    assert.equal(evaluateCell('B3', cells), '40')
    assert.equal(evaluateCell('B4', cells), '3')
    assert.equal(evaluateCell('C1', cells), '25')
    assert.equal(evaluateCell('D1', cells), '#CICLO')
  })
})
