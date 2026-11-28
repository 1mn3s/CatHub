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
