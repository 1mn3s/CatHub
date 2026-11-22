import { createHash, randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import type { PageRow } from '../library/repository.js'
export { db }
export type Revision = {
  id: string
  page_id: string
  user_id: string
  kind: string
  snapshot_json: string
  fingerprint: string
  created_at: string
}
export const revisions = (uid: string, id: string) =>
  db
    .prepare('SELECT * FROM page_revisions WHERE user_id=? AND page_id=? ORDER BY rowid DESC')
    .all(uid, id) as Revision[]
export const allPages = (uid: string) =>
  db.prepare('SELECT * FROM pages WHERE user_id=?').all(uid) as PageRow[]
export function snapshot(page: PageRow, kind: string) {
  const json = JSON.stringify({
    title: page.title,
    content_json: page.content_json,
    plain_text: page.plain_text,
    tags_json: page.tags_json,
    pinned: page.pinned
  })
  const hash = createHash('sha256').update(json).digest('hex')
  const latest = revisions(page.user_id, page.id)[0]
  if (latest?.fingerprint === hash) return latest.id
  if (kind === 'periodic' && latest && Date.now() - Date.parse(latest.created_at) < 300000)
    return latest.id
  const id = randomUUID()
  db.prepare('INSERT INTO page_revisions VALUES(?,?,?,?,?,?,?)').run(
    id,
    page.id,
    page.user_id,
    kind,
    json,
    hash,
    new Date().toISOString()
  )
  // Bound count and total storage per page, retaining the newest recovery point.
  let bytes = 0
  for (const [i, r] of revisions(page.user_id, page.id).entries()) {
    bytes += Buffer.byteLength(r.snapshot_json)
    if (i >= 30 || (i > 0 && bytes > 8 * 1024 * 1024))
      db.prepare('DELETE FROM page_revisions WHERE id=? AND user_id=?').run(r.id, page.user_id)
  }
  return id
}
export const trashed = (uid: string, id: string) =>
  db.prepare('SELECT * FROM page_trash WHERE user_id=? AND page_id=?').get(uid, id) as
    { page_id: string; batch_id: string; deleted_at: string } | undefined
