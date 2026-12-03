import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canMoveTo, countDescendants, folderPath } from './organization'
import type { PageMeta } from '../../types'

const page = (id: string, parentId: string | null = null): PageMeta => ({
  id, parentId, title: id, preview: '', tags: [], pinned: false, createdAt: '', updatedAt: ''
})

test('array and indexed lookups preserve hierarchy and prevent invalid moves', () => {
  const pages = [page('root'), page('child', 'root'), page('leaf', 'child')]
  for (const lookup of [pages, new Map(pages.map(p => [p.id, p]))]) {
    assert.equal(folderPath('leaf', lookup), 'root / child / leaf')
    assert.equal(folderPath('missing', lookup), '')
    assert.equal(canMoveTo(['root'], 'leaf', lookup), false)
    assert.equal(canMoveTo(['leaf'], 'root', lookup), true)
    assert.equal(canMoveTo(['leaf'], 'missing', lookup), false)
    assert.equal(canMoveTo(['root'], null, lookup), true)
  }
})

test('cycles terminate and descendants exclude overlapping selections', () => {
  const cycle = [page('a', 'b'), page('b', 'a')]
  assert.equal(canMoveTo(['other'], 'a', cycle), false)
  assert.equal(folderPath('a', cycle), 'b / a')
  assert.equal(countDescendants(['a'], cycle), 1)
  assert.equal(countDescendants(['a', 'b'], cycle), 0)
  const wide = [page('root'), ...Array.from({ length: 10000 }, (_, i) => page(String(i), 'root'))]
  assert.equal(countDescendants(['root', '0'], wide), 9999)
})
