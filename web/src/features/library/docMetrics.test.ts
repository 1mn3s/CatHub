import test from 'node:test'
import assert from 'node:assert/strict'
import { computeDocMetrics, estimateReadingMinutes, formatBytes } from './docMetrics.ts'

test('computeDocMetrics counts words, chars, inlineMath and extracts H1-H3 headings', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Introdução' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'A fórmula ' },
          { type: 'inlineMath', attrs: { formula: 'E=mc^2' } },
          { type: 'text', text: ' é clássica.' }
        ]
      },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Detalhes' }] },
      { type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: 'Ignorado no outline' }] },
      { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Subseção' }] }
    ]
  }
  const metrics = computeDocMetrics(doc)
  assert.equal(metrics.headings.length, 3)
  assert.deepEqual(
    metrics.headings.map((h) => ({ level: h.level, text: h.text, index: h.index })),
    [
      { level: 1, text: 'Introdução', index: 0 },
      { level: 2, text: 'Detalhes', index: 1 },
      { level: 3, text: 'Subseção', index: 2 }
    ]
  )
  assert.ok(metrics.words >= 8)
  assert.ok(metrics.chars >= 40)
  assert.equal(estimateReadingMinutes(0), 1)
  assert.equal(estimateReadingMinutes(401), 3)
})

test('formatBytes formats B, KB and MB cleanly', () => {
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(2048), '2.0 KB')
  assert.equal(formatBytes(1024 * 1024 * 2.5), '2.50 MB')
})

test('métricas de blocos reutilizados coincidem com JSON inclusive após edição e mudança de posição', async () => {
  const { Schema } = await import('@tiptap/pm/model')
  const { computeEditorMetrics } = await import('./docMetrics')
  const schema = new Schema({
    nodes: {
      doc: { content: '(paragraph|heading)+' },
      paragraph: { content: '(text|inlineMath)*' },
      heading: { content: 'text*', attrs: { level: { default: 1 } } },
      inlineMath: { inline: true, attrs: { formula: {} } },
      text: {}
    },
    marks: { bold: {} }
  })
  const a = schema.node('paragraph', null, [schema.text('est'), schema.text('udo', [schema.mark('bold')])])
  const b = schema.node('paragraph', null, [schema.text('fórmula '), schema.node('inlineMath', { formula: 'abc' })])
  const h = schema.node('heading', null, schema.text('Título'))
  const doc = schema.node('doc', null, [a, b, h])
  assert.equal(computeEditorMetrics(doc).words, 4)
  assert.deepEqual(computeEditorMetrics(doc), computeDocMetrics(doc.toJSON()))
  const next = schema.node('doc', null, [schema.node('heading'), h, a])
  assert.deepEqual(computeEditorMetrics(next), computeDocMetrics(next.toJSON()))
  assert.equal(computeEditorMetrics(next).headings[0].index, 1)
})
