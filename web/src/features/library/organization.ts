import type { PageMeta } from '../../types'

export const PAGE_DRAG_TYPE = 'application/x-cathub-pages'
export type LibraryBatch = {
  action: 'move' | 'delete' | 'pin' | 'unpin' | 'duplicate'
  ids: string[]
  parentId?: string | null
  recursive?: boolean
}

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

export function hasExternalFiles(transfer: DataTransfer): boolean {
  return (
    !transfer.types.includes(PAGE_DRAG_TYPE) &&
    !transfer.types.includes('application/x-cathub-page') &&
    (transfer.types.includes('Files') || (transfer.files && transfer.files.length > 0))
  )
}

type PageLookup = readonly PageMeta[] | ReadonlyMap<string, PageMeta>

function lookupPage(pages: PageLookup, id: string): PageMeta | undefined {
  return 'get' in pages ? pages.get(id) : pages.find((page) => page.id === id)
}

export function canMoveTo(ids: string[], destination: string | null, pages: PageLookup) {
  const selected = new Set(ids),
    visited = new Set<string>()
  let ancestor = destination
  while (ancestor) {
    if (selected.has(ancestor) || visited.has(ancestor)) return false
    visited.add(ancestor)
    const page = lookupPage(pages, ancestor)
    if (!page) return false
    ancestor = page.parentId
  }
  return true
}

export function folderPath(id: string, pages: PageLookup) {
  const parts: string[] = [],
    visited = new Set<string>()
  let page = lookupPage(pages, id)
  while (page && !visited.has(page.id)) {
    visited.add(page.id)
    parts.unshift(page.title)
    page = page.parentId ? lookupPage(pages, page.parentId) : undefined
  }
  return parts.join(' / ')
}

/** Counts descendants nested inside the selected items (excluding items already selected). */
export function countDescendants(ids: string[], pages: PageMeta[]): number {
  const selected = new Set(ids)
  const childrenByParent = new Map<string, string[]>()
  for (const page of pages) {
    if (!page.parentId) continue
    let list = childrenByParent.get(page.parentId)
    if (!list) {
      list = []
      childrenByParent.set(page.parentId, list)
    }
    list.push(page.id)
  }
  const visited = new Set<string>(ids)
  const queue = [...ids]
  let count = 0
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const current = queue[cursor]
    for (const childId of childrenByParent.get(current) || []) {
      if (visited.has(childId)) continue
      visited.add(childId)
      if (!selected.has(childId)) count++
      queue.push(childId)
    }
  }
  return count
}

const KNOWN_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'csv',
  'zip',
  'rar',
  '7z',
  'tar',
  'gz',
  'mp3',
  'wav',
  'ogg',
  'mp4',
  'webm',
  'mkv',
  'json',
  'xml',
  'yaml',
  'yml',
  'epub',
  'sql'
])

export function attachmentBadge(page: PageMeta): string | null {
  const candidate = page.title.trim() || page.preview.trim()
  const match = candidate.match(/\.([a-z0-9]{2,5})$/i)
  if (!match) return null
  const ext = match[1].toLowerCase()
  return KNOWN_EXTENSIONS.has(ext) ? ext.toUpperCase() : null
}
