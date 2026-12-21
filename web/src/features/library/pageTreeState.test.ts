import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EXPANDED_TREE_STORAGE_KEY,
  expandTreeNodes,
  persistExpandedTreeIds,
  pruneExpandedTreeIds,
  readExpandedTreeIds,
  toggleTreeNodeExpanded
} from './pageTreeState.ts'

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    }
  }
}

test('sidebar tree starts collapsed by default and persists only explicitly expanded nodes', () => {
  const storage = memoryStorage()
  assert.deepEqual([...readExpandedTreeIds(storage)], [])

  const opened = expandTreeNodes(new Set(), ['folder-a'])
  persistExpandedTreeIds(opened, storage)
  assert.deepEqual([...readExpandedTreeIds(storage)], ['folder-a'])

  // Corrupt storage falls back safely to collapsed state.
  const corrupt = memoryStorage({ [EXPANDED_TREE_STORAGE_KEY]: '{not-json' })
  assert.deepEqual([...readExpandedTreeIds(corrupt)], [])
})

test('expanding opens only one level and collapsing closes nested descendants so reopening does not cascade', () => {
  const childrenMap = new Map<string | null, Array<{ id: string }>>([
    [null, [{ id: 'root' }]],
    ['root', [{ id: 'sub-a' }, { id: 'sub-b' }]],
    ['sub-a', [{ id: 'leaf-1' }, { id: 'leaf-2' }]]
  ])

  // 1. Open root -> only root is expanded, sub-a and sub-b remain closed.
  let expanded = toggleTreeNodeExpanded(new Set(), 'root', childrenMap)
  assert.deepEqual([...expanded], ['root'])

  // 2. Open sub-a -> root and sub-a are expanded, sub-b remains closed.
  expanded = toggleTreeNodeExpanded(expanded, 'sub-a', childrenMap)
  assert.deepEqual([...expanded].sort(), ['root', 'sub-a'])

  // 3. Collapse root -> removes root AND nested sub-a.
  expanded = toggleTreeNodeExpanded(expanded, 'root', childrenMap)
  assert.deepEqual([...expanded], [])

  // 4. Reopen root -> opens ONLY root, without cascading sub-a open.
  expanded = toggleTreeNodeExpanded(expanded, 'root', childrenMap)
  assert.deepEqual([...expanded], ['root'])
})

test('expandTreeNodes and pruneExpandedTreeIds preserve reference identity when unchanged', () => {
  const base = new Set(['a', 'b'])
  assert.equal(expandTreeNodes(base, ['a']), base)
  assert.equal(pruneExpandedTreeIds(base, new Set(['a', 'b', 'c'])), base)

  const pruned = pruneExpandedTreeIds(base, new Set(['b']))
  assert.deepEqual([...pruned], ['b'])
})
