export const EXPANDED_TREE_STORAGE_KEY = 'cathub.sidebar.expandedTreeIds'

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function readExpandedTreeIds(storage?: StorageLike | null): Set<string> {
  const store = resolveStorage(storage)
  if (!store) return new Set()
  try {
    const raw = store.getItem(EXPANDED_TREE_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0))
  } catch {
    return new Set()
  }
}

export function persistExpandedTreeIds(expanded: Set<string>, storage?: StorageLike | null): void {
  const store = resolveStorage(storage)
  if (!store) return
  try {
    store.setItem(EXPANDED_TREE_STORAGE_KEY, JSON.stringify([...expanded]))
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function collectTreeDescendantIds<T extends { id: string }>(
  rootId: string,
  childrenMap?: Map<string | null, T[]>
): string[] {
  if (!childrenMap) return []
  const descendants: string[] = []
  const seen = new Set<string>([rootId])
  const stack = [...(childrenMap.get(rootId) || [])]
  while (stack.length > 0) {
    const current = stack.pop()!
    if (seen.has(current.id)) continue
    seen.add(current.id)
    descendants.push(current.id)
    const kids = childrenMap.get(current.id)
    if (kids?.length) {
      for (const kid of kids) stack.push(kid)
    }
  }
  return descendants
}

/**
 * Toggles a single sidebar tree node:
 * - Expanding opens ONLY that node (1 level; children stay collapsed unless opened explicitly).
 * - Collapsing closes the node AND any expanded descendants inside it, so reopening it later
 *   never cascades open previously expanded subtrees.
 */
export function toggleTreeNodeExpanded<T extends { id: string }>(
  prev: Set<string>,
  id: string,
  childrenMap?: Map<string | null, T[]>
): Set<string> {
  const next = new Set(prev)
  if (next.has(id)) {
    next.delete(id)
    for (const descendantId of collectTreeDescendantIds(id, childrenMap)) {
      next.delete(descendantId)
    }
  } else {
    next.add(id)
  }
  return next
}

export function expandTreeNodes(prev: Set<string>, ids: Iterable<string>): Set<string> {
  let changed = false
  for (const id of ids) {
    if (id && !prev.has(id)) {
      changed = true
      break
    }
  }
  if (!changed) return prev
  const next = new Set(prev)
  for (const id of ids) {
    if (id) next.add(id)
  }
  return next
}

export function pruneExpandedTreeIds(prev: Set<string>, existingIds: Set<string>): Set<string> {
  if (!prev.size) return prev
  let changed = false
  for (const id of prev) {
    if (!existingIds.has(id)) {
      changed = true
      break
    }
  }
  if (!changed) return prev
  const next = new Set<string>()
  for (const id of prev) {
    if (existingIds.has(id)) next.add(id)
  }
  return next
}
