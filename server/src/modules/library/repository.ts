import { randomUUID } from 'node:crypto'
import { db, stmt } from '../../persistence/connection.js'
import { normalizeDoc, plainText } from '../../content.js'
import { isDocumentView } from '../../document-views.js'
import { extractFolderLockFromDoc, stripFolderLockFromDoc } from './folder-lock.js'

export type PageRow = {
  id: string
  user_id: string
  parent_id: string | null
  title: string
  content_json: string
  plain_text: string
  tags_json: string
  pinned: number
  version: number
  created_at: string
  updated_at: string
}
export type PageMetaRow = {
  document_view?: string
  locked?: number
  id: string
  parent_id: string | null
  title: string
  preview: string
  tags_json: string
  pinned: number
  version: number
  created_at: string
  updated_at: string
}
export type UploadRow = {
  id: string
  user_id: string
  original_name: string
  stored_name: string
  mime: string
  size: number
  created_at: string
}
export const now = () => new Date().toISOString()
export const emptyDoc = () => ({ type: 'doc', content: [{ type: 'paragraph' }] })
export const parsePage = (p: PageRow) => pageFromContent(p, JSON.parse(p.content_json))

export const pageFromContent = (p: PageRow, rawContent: ReturnType<typeof normalizeDoc>) => {
  const locked = extractFolderLockFromDoc(rawContent) !== null
  return {
    id: p.id,
    parentId: p.parent_id,
    title: p.title,
    content: stripFolderLockFromDoc(rawContent),
    plainText: p.plain_text,
    tags: JSON.parse(p.tags_json) as string[],
    pinned: !!p.pinned,
    version: p.version ?? 1,
    locked,
    createdAt: p.created_at,
    updatedAt: p.updated_at
  }
}
export const parsePageMeta = (p: PageMetaRow) => ({
  documentView: isDocumentView(p.document_view) ? p.document_view : 'note',
  locked: Boolean(p.locked),
  id: p.id,
  parentId: p.parent_id,
  title: p.title,
  preview: p.preview,
  tags: JSON.parse(p.tags_json) as string[],
  pinned: !!p.pinned,
  version: p.version ?? 1,
  createdAt: p.created_at,
  updatedAt: p.updated_at
})
export const getPage = (id: string, userId: string) =>
  stmt('SELECT * FROM pages WHERE id=? AND user_id=?').get(id, userId) as PageRow | undefined
export const pageExists = (id: string, userId: string) =>
  !!stmt('SELECT 1 FROM pages WHERE id=? AND user_id=?').get(id, userId)
export const listPages = (userId: string) =>
  stmt('SELECT * FROM pages WHERE user_id=? ORDER BY pinned DESC, updated_at DESC').all(
    userId
  ) as PageRow[]
export const listPagesMeta = (userId: string) =>
  stmt(
    `SELECT id,parent_id,title,substr(plain_text,1,180) AS preview,tags_json,pinned,version,created_at,updated_at,
      json_extract(content_json,'$.attrs.documentView') AS document_view,
      CASE WHEN json_extract(content_json,'$.attrs.folderLock.hash') IS NOT NULL THEN 1 ELSE 0 END AS locked
     FROM pages WHERE user_id=? ORDER BY pinned DESC, updated_at DESC`
  ).all(userId) as PageMetaRow[]
export const searchPagesFts = (userId: string, ftsQuery: string) =>
  stmt(
    `SELECT p.id,p.parent_id,p.title,
      COALESCE(NULLIF(snippet(knowledge_fts,4,'','','…',24),''), substr(p.plain_text,1,180)) AS preview,
      p.tags_json,p.pinned,p.version,p.created_at,p.updated_at,
      json_extract(p.content_json,'$.attrs.documentView') AS document_view,
      CASE WHEN json_extract(p.content_json,'$.attrs.folderLock.hash') IS NOT NULL THEN 1 ELSE 0 END AS locked
     FROM knowledge_fts
     JOIN pages p ON p.id=knowledge_fts.entity_id
     WHERE knowledge_fts MATCH ? AND knowledge_fts.kind='note' AND p.user_id=?
     ORDER BY p.pinned DESC, bm25(knowledge_fts,0,0,0,5.0,1.0,2.0), p.updated_at DESC`
  ).all(ftsQuery, userId) as PageMetaRow[]
export const searchPagesLike = (userId: string, pattern: string) =>
  stmt(
    `SELECT id,parent_id,title,substr(plain_text,1,180) AS preview,tags_json,pinned,version,created_at,updated_at,
      json_extract(content_json,'$.attrs.documentView') AS document_view,
      CASE WHEN json_extract(content_json,'$.attrs.folderLock.hash') IS NOT NULL THEN 1 ELSE 0 END AS locked
     FROM pages
     WHERE user_id=? AND (lower(title) LIKE ? ESCAPE '\\' OR lower(plain_text) LIKE ? ESCAPE '\\' OR lower(tags_json) LIKE ? ESCAPE '\\')
     ORDER BY pinned DESC, updated_at DESC`
  ).all(userId, pattern, pattern, pattern) as PageMetaRow[]
export const listPageParents = (userId: string) =>
  stmt('SELECT id,parent_id FROM pages WHERE user_id=?').all(userId) as Array<{
    id: string
    parent_id: string | null
  }>
// A single-note access only needs the note and its ancestors. UNION also stops cycles.
export const listPageLockPath = (id: string, userId: string) =>
  stmt(`WITH RECURSIVE path(id, parent_id) AS (
    SELECT id, parent_id FROM pages WHERE id = ? AND user_id = ?
    UNION
    SELECT p.id, p.parent_id FROM pages p JOIN path ON path.parent_id = p.id WHERE p.user_id = ?
  )
  SELECT p.id, p.parent_id,
    json_extract(p.content_json,'$.attrs.folderLock.hash') IS NOT NULL AS locked
  FROM path JOIN pages p ON p.id = path.id WHERE p.user_id = ?`)
    .all(id, userId, userId, userId) as Array<{ id: string; parent_id: string | null; locked: number }>

export const listPageLockNodes = (userId: string) =>
  stmt(
    `SELECT id, parent_id,
      CASE WHEN json_extract(content_json,'$.attrs.folderLock.hash') IS NOT NULL THEN 1 ELSE 0 END AS locked
     FROM pages WHERE user_id=?`
  ).all(userId) as Array<{ id: string; parent_id: string | null; locked: number }>
export const listPageStatsRows = (userId: string) =>
  stmt('SELECT tags_json,updated_at FROM pages WHERE user_id=?').all(userId) as Array<{
    tags_json: string
    updated_at: string
  }>
export const movePageParent = (id: string, userId: string, parentId: string | null, date: string) =>
  stmt('UPDATE pages SET parent_id=?,updated_at=?,version=version+1 WHERE id=? AND user_id=?').run(
    parentId,
    date,
    id,
    userId
  )
export const setPagePinned = (id: string, userId: string, pinned: boolean, date: string) =>
  stmt('UPDATE pages SET pinned=?,updated_at=?,version=version+1 WHERE id=? AND user_id=?').run(
    pinned ? 1 : 0,
    date,
    id,
    userId
  )
export function collectDescendantIds(roots: string[], userId: string): string[] {
  const rows = listPageParents(userId)
  const children = new Map<string, string[]>()
  for (const row of rows) {
    if (!row.parent_id) continue
    let list = children.get(row.parent_id)
    if (!list) {
      list = []
      children.set(row.parent_id, list)
    }
    list.push(row.id)
  }
  const visited = new Set<string>()
  const queue = [...roots]
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const id = queue[cursor]
    if (visited.has(id)) continue
    visited.add(id)
    for (const childId of children.get(id) || []) {
      if (!visited.has(childId)) queue.push(childId)
    }
  }
  return [...visited]
}
export function insertClonedPageRow(
  row: Pick<PageRow, 'id' | 'user_id' | 'parent_id' | 'title' | 'content_json' | 'plain_text' | 'tags_json' | 'pinned' | 'created_at' | 'updated_at'>
) {
  stmt(
    'INSERT INTO pages (id,user_id,parent_id,title,content_json,plain_text,tags_json,pinned,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)'
  ).run(
    row.id,
    row.user_id,
    row.parent_id,
    row.title,
    row.content_json,
    row.plain_text,
    row.tags_json,
    row.pinned,
    row.created_at,
    row.updated_at
  )
}
export const findNoteBacklinks = (userId: string, pageId: string) => {
  const token = `#document=${pageId}`
  const pattern = `%${token}%`
  const notes = stmt(
    `SELECT id,title FROM pages WHERE user_id=? AND id<>? AND content_json LIKE ? ORDER BY title`
  ).all(userId, pageId, pattern) as Array<{ id: string; title: string }>
  const lessons = stmt(
    `SELECT DISTINCT i.id,i.title FROM curriculum_items i
     LEFT JOIN curriculum_lesson_notes n ON n.lesson_id=i.id AND n.user_id=i.user_id AND n.page_id=?
     LEFT JOIN curriculum_lessons l ON l.item_id=i.id AND l.user_id=i.user_id
     WHERE i.user_id=? AND (n.page_id IS NOT NULL OR l.content_json LIKE ?)
     ORDER BY i.title`
  ).all(pageId, userId, pattern) as Array<{ id: string; title: string }>
  return { notes, lessons }
}
export const createPage = (
  userId: string,
  title: string,
  parentId: string | null = null,
  content: unknown = emptyDoc(),
  tags: string[] = []
) => {
  const id = randomUUID(),
    date = now(),
    safeContent = normalizeDoc(content)
  stmt(
    'INSERT INTO pages (id,user_id,parent_id,title,content_json,plain_text,tags_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)'
  ).run(
    id,
    userId,
    parentId,
    title,
    JSON.stringify(safeContent),
    plainText(safeContent),
    JSON.stringify(tags),
    date,
    date
  )
  return getPage(id, userId)!
}

export function updatePageRow(page: Omit<PageRow, 'version'> & { version?: number }) {
  stmt(
    `UPDATE pages SET parent_id=?,title=?,content_json=?,plain_text=?,tags_json=?,pinned=?,updated_at=?,version=version+1 WHERE id=? AND user_id=?`
  ).run(
    page.parent_id,
    page.title,
    page.content_json,
    page.plain_text,
    page.tags_json,
    page.pinned,
    page.updated_at,
    page.id,
    page.user_id
  )
}
export function updatePageRowExpectedVersion(page: PageRow, expectedVersion: number): boolean {
  const res = stmt(
    `UPDATE pages SET parent_id=?,title=?,content_json=?,plain_text=?,tags_json=?,pinned=?,updated_at=?,version=version+1 WHERE id=? AND user_id=? AND version=?`
  ).run(
    page.parent_id,
    page.title,
    page.content_json,
    page.plain_text,
    page.tags_json,
    page.pinned,
    page.updated_at,
    page.id,
    page.user_id,
    expectedVersion
  )
  return res.changes > 0
}
export function deletePageRow(id: string, userId: string) {
  db.transaction(() => {
    stmt('UPDATE pages SET parent_id=NULL, updated_at=?, version=version+1 WHERE parent_id=? AND user_id=?').run(now(), id, userId)
    stmt('DELETE FROM pages WHERE id=? AND user_id=?').run(id, userId)
  })()
}
export function countAttachments(userId: string) {
  return (stmt('SELECT COUNT(*) n FROM uploads WHERE user_id=?').get(userId) as { n: number }).n
}

export type TrashedPageRow = PageRow & {
  meta_kind: string | null
  meta_icon: string | null
  deleted_at: string
}

export function archivePageToTrash(
  row: PageRow,
  deletedAt: string,
  meta?: { kind?: string; icon?: string } | null
) {
  stmt(
    `INSERT OR REPLACE INTO trashed_pages
     (id,user_id,parent_id,title,content_json,plain_text,tags_json,pinned,meta_kind,meta_icon,created_at,updated_at,deleted_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    row.id,
    row.user_id,
    row.parent_id,
    row.title,
    row.content_json,
    row.plain_text,
    row.tags_json,
    row.pinned,
    meta?.kind ?? null,
    meta?.icon ?? null,
    row.created_at,
    row.updated_at,
    deletedAt
  )
}

export const listTrashedPages = (userId: string) =>
  stmt(
    `SELECT id,user_id,parent_id,title,content_json,plain_text,tags_json,pinned,meta_kind,meta_icon,created_at,updated_at,deleted_at
     FROM trashed_pages WHERE user_id=? ORDER BY deleted_at DESC LIMIT 300`
  ).all(userId) as TrashedPageRow[]

export const getTrashedPage = (id: string, userId: string) =>
  stmt('SELECT * FROM trashed_pages WHERE id=? AND user_id=?').get(id, userId) as
    | TrashedPageRow
    | undefined

export const deleteTrashedPage = (id: string, userId: string) =>
  stmt('DELETE FROM trashed_pages WHERE id=? AND user_id=?').run(id, userId).changes > 0

export const emptyUserTrash = (userId: string) =>
  stmt('DELETE FROM trashed_pages WHERE user_id=?').run(userId).changes

export type PageRevisionRow = {
  id: string
  page_id: string
  user_id: string
  title: string
  content_json: string
  plain_text: string
  reason: string
  created_at: string
}

export type PageRevisionMetaRow = {
  id: string
  page_id: string
  title: string
  reason: string
  preview: string
  created_at: string
}

export function insertPageRevision(row: PageRevisionRow) {
  stmt(
    `INSERT INTO note_snapshots (id,page_id,user_id,title,content_json,plain_text,reason,created_at)
     VALUES (?,?,?,?,?,?,?,?)`
  ).run(
    row.id,
    row.page_id,
    row.user_id,
    row.title,
    row.content_json,
    row.plain_text,
    row.reason,
    row.created_at
  )
}

export const latestPageRevision = (pageId: string, userId: string) =>
  stmt(
    'SELECT id,created_at FROM note_snapshots WHERE page_id=? AND user_id=? ORDER BY created_at DESC LIMIT 1'
  ).get(pageId, userId) as { id: string; created_at: string } | undefined

export const revisionContent = (id: string, userId: string) =>
  (stmt('SELECT content_json FROM note_snapshots WHERE id=? AND user_id=?')
    .get(id, userId) as { content_json: string } | undefined)?.content_json

export const listPageRevisionMeta = (pageId: string, userId: string) =>
  stmt(
    `SELECT id,page_id,title,reason,substr(plain_text,1,160) AS preview,created_at
     FROM note_snapshots WHERE page_id=? AND user_id=? ORDER BY created_at DESC LIMIT 50`
  ).all(pageId, userId) as PageRevisionMetaRow[]

export const getPageRevisionRow = (revId: string, pageId: string, userId: string) =>
  stmt('SELECT * FROM note_snapshots WHERE id=? AND page_id=? AND user_id=?').get(
    revId,
    pageId,
    userId
  ) as PageRevisionRow | undefined

export function pruneOldRevisions(pageId: string, userId: string, keep = 30) {
  stmt(
    `DELETE FROM note_snapshots
     WHERE page_id=? AND user_id=? AND id NOT IN (
       SELECT id FROM note_snapshots WHERE page_id=? AND user_id=? ORDER BY created_at DESC LIMIT ?
     )`
  ).run(pageId, userId, pageId, userId, keep)
}

export function listGraphSources(userId: string) {
  const pages = stmt(
    'SELECT id,parent_id,title,content_json,pinned,updated_at FROM pages WHERE user_id=? ORDER BY title'
  ).all(userId) as Array<{
    id: string
    parent_id: string | null
    title: string
    content_json: string
    pinned: number
  version: number
    updated_at: string
  }>
  const lessonLinks = stmt(
    `SELECT i.id AS lesson_id, i.title AS lesson_title, n.page_id
     FROM curriculum_lesson_notes n
     JOIN curriculum_items i ON i.id=n.lesson_id AND i.user_id=n.user_id
     WHERE n.user_id=?`
  ).all(userId) as Array<{ lesson_id: string; lesson_title: string; page_id: string }>
  return { pages, lessonLinks }
}
