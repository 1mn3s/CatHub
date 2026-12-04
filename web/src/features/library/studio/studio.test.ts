import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { evaluateCell, colIndexToLetter } from './spreadsheetModel'
import { validateStudioSource } from './validation'
import { parseFlowchart, serializeFlowchart } from './flowchart'
import { flattenTree, layoutMindmap, moveMindmapNode } from './mindmapModel'
import {
  STUDIO_LANGUAGES,
  defaultSourceForStudio,
  isStudioLanguage,
  MERMAID_TEMPLATES,
  defaultMindmap
} from './types'

describe('Studio blocks', () => {
  it('provides valid default JSON for every studio language', () => {
    for (const lang of STUDIO_LANGUAGES) {
      assert.equal(isStudioLanguage(lang), true)
      const raw = defaultSourceForStudio(lang)
      const parsed = JSON.parse(raw)
      assert.equal(typeof parsed, 'object')
      assert.ok(parsed.title)
      assert.equal(validateStudioSource(lang, raw), null, lang)
    }
    assert.equal(isStudioLanguage('javascript'), false)
    assert.ok(MERMAID_TEMPLATES.length >= 4)
  })

  it('preserves flowchart labels, shapes, branches and direction through visual edits', () => {
    const chart = parseFlowchart(MERMAID_TEMPLATES[0].code)
    assert.ok(chart)
    const roundTrip = parseFlowchart(serializeFlowchart(chart))
    assert.deepEqual(roundTrip, chart)
    assert.equal(parseFlowchart('sequenceDiagram\n A->>B: mensagem'), null)
    assert.equal(parseFlowchart('flowchart LR\n subgraph Grupo\n A-->B\n end'), null)
    assert.equal(parseFlowchart('flowchart LR\n A((Especial)) --> B'), null)
    assert.equal(parseFlowchart('flowchart LR\n A[Texto]\n style A fill:red'), null)
  })

  it('rejects corrupt imports rather than showing examples or crashing', () => {
    for (const source of ['null', '[]', '{', '{"title":"x","root":{"id":"a"}}']) assert.ok(validateStudioSource('mindmap', source))
    assert.ok(validateStudioSource('geomap', '{"title":"x","region":"world","pins":[null]}'))
    assert.ok(validateStudioSource('kanban', '{"title":"x","columns":[{"id":"x","title":"x","cards":null}]}'))
    const data = defaultMindmap()
    data.root.children[0].id = data.root.id
    assert.ok(validateStudioSource('mindmap', JSON.stringify(data)))
  })

  it('moves full mindmap branches without cycles, data loss or changing the root', () => {
    const { root } = defaultMindmap()
    const moved = moveMindmapNode(root, 'mm-1', 'mm-2')
    assert.equal(flattenTree(moved).find(item => item.node.id === 'mm-1')?.parent?.id, 'mm-2')
    assert.equal(flattenTree(moved).length, flattenTree(root).length)
    assert.equal(moveMindmapNode(root, 'root', 'mm-1'), root)
    assert.equal(moveMindmapNode(root, 'mm-1', 'mm-1a'), root)
    const layout = layoutMindmap(moved)
    assert.equal(layout.items.length, flattenTree(root).length)
    assert.ok(layout.items.every(item => item.x >= 96 && item.x + 96 < layout.width && item.y >= 36 && item.y + 36 <= layout.height))
  })

  it('propagates aggregate errors, ignores blank cells and bounds expensive formulas', () => {
    assert.equal(evaluateCell('A1', { A1: '=SUM(A1:A2)' }), '#CICLO')
    assert.equal(evaluateCell('A1', { A1: '=AVG(B1:B3)', B1: '10', B2: '', B3: '20' }), '15')
    assert.equal(evaluateCell('A1', { A1: '=COUNT(B1:B3)', B1: '10', B2: '', B3: 'texto' }), '1')
    assert.equal(evaluateCell('A1', { A1: '=B1+1', B1: '=1/0' }), '#ERRO')
    assert.equal(evaluateCell('A1', { A1: '=SUM(B1:B999999999)' }), '#LIMITE')
    assert.equal(evaluateCell('A1', { A1: '=SUM(AVG(B1:B2),2)', B1: '10', B2: '20' }), '17')
    assert.equal(evaluateCell('A1', { A1: '=B1', B1: 'Texto vinculado' }), 'Texto vinculado')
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
