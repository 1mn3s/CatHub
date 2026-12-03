import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changeDocumentView, documentView, DOCUMENT_VIEWS, updateVisualSource, visualSource } from './documentViews'
import { normalizeDoc } from '../../../../server/src/content'
import type { NoteDoc } from '../../types'

test('changing document formats preserves notes, independent visual data and active type', () => {
  const text: NoteDoc = { type: 'paragraph', content: [{ type: 'text', text: 'Conceito preservado' }] }
  const original: NoteDoc = { type: 'doc', content: [text] }
  let doc = changeDocumentView(original, 'mindmap', 'Minha nota')
  assert.equal(documentView(doc), 'mindmap')
  assert.equal(JSON.parse(visualSource(doc, 'mindmap')).root.children[0].label, 'Conceito preservado')
  const map = visualSource(doc, 'mindmap').replace('Minha nota', 'Mapa personalizado')
  doc = updateVisualSource(doc, 'mindmap', map)
  doc = changeDocumentView(doc, 'mermaid', 'Minha nota')
  const flowchart = 'flowchart TD\n A[Conteúdo próprio] --> B[Fim]'
  doc = updateVisualSource(doc, 'mermaid', flowchart)
  for (const view of DOCUMENT_VIEWS) {
    doc = normalizeDoc(changeDocumentView(doc, view, 'Minha nota'))
    assert.equal(documentView(doc), view)
    assert.deepEqual(doc.content?.[0], text)
    assert.equal(visualSource(doc, 'mindmap'), map)
    assert.equal(visualSource(doc, 'mermaid'), flowchart)
  }
  const count = doc.content?.length
  doc = changeDocumentView(doc, 'mindmap', 'Minha nota')
  assert.equal(doc.content?.length, count)
  assert.deepEqual(original, { type: 'doc', content: [text] })
})

test('only supported document types survive server normalization at the document root', () => {
  assert.equal(normalizeDoc({ type: 'doc', attrs: { documentView: 'invalid' } }).attrs?.documentView, undefined)
  assert.equal(normalizeDoc({ type: 'doc', content: [{ type: 'paragraph', attrs: { documentView: 'mindmap' } }] })
    .content?.[0].attrs?.documentView, undefined)
})
