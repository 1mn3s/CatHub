import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computeForceLayout } from './forceLayout'
import type { GraphNode } from './forceLayout'

test('layout handles empty graphs and preserves the input while bounding coordinates', () => {
  assert.deepEqual(computeForceLayout([], [], 960, 620), [])
  const nodes: GraphNode[] = Array.from({ length: 30 }, (_, i) => ({
    id: String(i), entityId: String(i), title: String(i), kind: 'note', parentId: null,
    orphan: false, pinned: false, degree: 0
  }))
  const before = structuredClone(nodes)
  const layout = computeForceLayout(nodes, [
    { source: '0', target: '1', kind: 'wikilink' },
    { source: '0', target: 'missing', kind: 'wikilink' }
  ], 960, 620, '0')
  assert.deepEqual(nodes, before)
  assert.equal(layout[0].x, 480)
  assert.equal(layout[0].y, 310)
  assert.ok(layout.every(n => Number.isFinite(n.x) && n.x >= 28 && n.x <= 932 &&
    Number.isFinite(n.y) && n.y >= 28 && n.y <= 592))
})
