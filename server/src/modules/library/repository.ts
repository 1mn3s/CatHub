import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { normalizeDoc, plainText } from '../../content.js'

export type PageRow = {
  id: string
  user_id: string
  parent_id: string | null
  title: string
  content_json: string
  plain_text: string
  tags_json: string
  pinned: number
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
export const parsePage = (p: PageRow) => ({
  id: p.id,
  parentId: p.parent_id,
  title: p.title,
  content: JSON.parse(p.content_json),
  plainText: p.plain_text,
  tags: JSON.parse(p.tags_json) as string[],
  pinned: !!p.pinned,
  createdAt: p.created_at,
  updatedAt: p.updated_at
})
export const getPage = (id: string, userId: string) =>
  db.prepare('SELECT * FROM pages WHERE id=? AND user_id=? AND NOT EXISTS (SELECT 1 FROM page_trash WHERE page_id=pages.id)').get(id, userId) as PageRow | undefined
export const listPages = (userId: string) =>
  db
    .prepare('SELECT * FROM pages WHERE user_id=? AND NOT EXISTS (SELECT 1 FROM page_trash WHERE page_id=pages.id) ORDER BY pinned DESC, updated_at DESC')
    .all(userId) as PageRow[]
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
  db.prepare(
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

export function updatePageRow(page: PageRow) {
  db.prepare(
    `UPDATE pages SET parent_id=?,title=?,content_json=?,plain_text=?,tags_json=?,pinned=?,updated_at=? WHERE id=? AND user_id=?`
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
export function deletePageRow(id: string, userId: string) {
  db.transaction(() => {
    db.prepare('UPDATE pages SET parent_id=NULL WHERE parent_id=? AND user_id=?').run(id, userId)
    db.prepare('DELETE FROM pages WHERE id=? AND user_id=?').run(id, userId)
  })()
}
export function countAttachments(userId: string) {
  return (db.prepare('SELECT COUNT(*) n FROM uploads WHERE user_id=?').get(userId) as { n: number })
    .n
}
