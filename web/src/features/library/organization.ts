import type { PageMeta } from '../../types'

export const PAGE_DRAG_TYPE = 'application/x-cathub-pages'
export type LibraryBatch = { action: 'move' | 'delete'; ids: string[]; parentId?: string | null }

export function readDraggedPages(transfer: DataTransfer): string[] {
  try {
    const value: unknown = JSON.parse(transfer.getData(PAGE_DRAG_TYPE))
    if (Array.isArray(value) && value.every((id) => typeof id === 'string')) return value
  } catch {
    /* Support older single-page drags. */
  }
  const id = transfer.getData('application/x-cathub-page')
  return id ? [id] : []
}

export function canMoveTo(ids: string[], destination: string | null, pages: PageMeta[]) {
  const selected = new Set(ids),
    visited = new Set<string>()
  let ancestor = destination
  while (ancestor) {
    if (selected.has(ancestor) || visited.has(ancestor)) return false
    visited.add(ancestor)
    const page = pages.find((page) => page.id === ancestor)
    if (!page) return false
    ancestor = page.parentId
  }
  return true
}

export function folderPath(id: string, pages: PageMeta[]) {
  const parts: string[] = [],
    visited = new Set<string>()
  let page = pages.find((page) => page.id === id)
  while (page && !visited.has(page.id)) {
    visited.add(page.id)
    parts.unshift(page.title)
    page = pages.find((item) => item.id === page!.parentId)
  }
  return parts.join(' / ')
}
