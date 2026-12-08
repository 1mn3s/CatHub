import type { PageMeta } from '../../types'

export type SmartFolder = {
  id: string
  name: string
  builtIn?: boolean
  query?: string
  tag?: string
  updatedWithinDays?: number
  notUpdatedWithinDays?: number
  pinnedOnly?: boolean
  withoutTags?: boolean
}

const STORAGE_KEY = 'cathub.smartFolders.v1'

export const DEFAULT_SMART_FOLDERS: SmartFolder[] = [
  {
    id: 'builtin-week',
    name: 'Alterados nesta semana',
    builtIn: true,
    updatedWithinDays: 7
  },
  {
    id: 'builtin-stale',
    name: 'Sem alterações há 14+ dias',
    builtIn: true,
    notUpdatedWithinDays: 14
  }
]

export function loadSmartFolders(): SmartFolder[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (Array.isArray(raw)) {
      const custom = raw.filter(
        (item): item is SmartFolder =>
          item &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          !item.builtIn
      )
      return [...DEFAULT_SMART_FOLDERS, ...custom]
    }
  } catch {
    /* ignore storage errors */
  }
  return [...DEFAULT_SMART_FOLDERS]
}

export function saveCustomSmartFolders(folders: SmartFolder[]) {
  try {
    const custom = folders.filter((f) => !f.builtIn)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(custom))
  } catch {
    /* ignore storage errors */
  }
}

export function matchesSmartFolder(
  page: PageMeta,
  isFolder: boolean,
  folder: SmartFolder,
  nowMs = Date.now()
): boolean {
  if (isFolder) return false
  if (folder.pinnedOnly && !page.pinned) return false
  if (folder.withoutTags && (page.tags || []).some((t) => t.trim().length > 0)) return false
  if (folder.tag) {
    const needle = folder.tag.trim().toLowerCase()
    const hasTag = (page.tags || []).some((t) => t.trim().toLowerCase() === needle)
    if (!hasTag) return false
  }
  if (folder.query && folder.query.trim()) {
    const q = folder.query.trim().toLowerCase()
    const hay = `${page.title} ${page.preview || ''} ${(page.tags || []).join(' ')}`.toLowerCase()
    if (!hay.includes(q)) return false
  }
  const updatedMs = Date.parse(page.updatedAt)
  if (Number.isFinite(updatedMs)) {
    const ageDays = (nowMs - updatedMs) / (24 * 60 * 60 * 1000)
    if (folder.updatedWithinDays && ageDays > folder.updatedWithinDays) return false
    if (folder.notUpdatedWithinDays && ageDays < folder.notUpdatedWithinDays) return false
  }
  return true
}
