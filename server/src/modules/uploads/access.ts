import { db, stmt } from '../../persistence/connection.js'
import { extractAttachmentUrlsFromContent } from '../../persistence/migrations/036-performance-and-sync-seq.js'
import { assertPageUnlocked } from '../library/service.js'

export function syncDirtyAttachmentRefs(userId: string) {
  const dirty = stmt(
    `SELECT d.page_id, p.content_json
     FROM page_attachment_refs_dirty d
     LEFT JOIN pages p ON p.id = d.page_id AND p.user_id = d.user_id
     WHERE d.user_id = ?`
  ).all(userId) as Array<{ page_id: string; content_json: string | null }>
  if (dirty.length === 0) return

  const delRefs = stmt('DELETE FROM page_attachment_refs WHERE user_id = ? AND page_id = ?')
  const insRef = stmt(
    'INSERT OR IGNORE INTO page_attachment_refs(user_id, url, page_id) VALUES (?, ?, ?)'
  )
  const delDirty = stmt('DELETE FROM page_attachment_refs_dirty WHERE page_id = ?')

  db.transaction(() => {
    for (const row of dirty) {
      delRefs.run(userId, row.page_id)
      if (row.content_json) {
        for (const url of extractAttachmentUrlsFromContent(row.content_json)) {
          insRef.run(userId, url, row.page_id)
        }
      }
      delDirty.run(row.page_id)
    }
  })()
}

export function listAttachmentRefsMap(userId: string): Map<string, string[]> {
  syncDirtyAttachmentRefs(userId)
  const map = new Map<string, string[]>()
  for (const row of stmt(
    'SELECT url, page_id FROM page_attachment_refs WHERE user_id = ?'
  ).iterate(userId) as Iterable<{ url: string; page_id: string }>) {
    let list = map.get(row.url)
    if (!list) {
      list = []
      map.set(row.url, list)
    }
    list.push(row.page_id)
  }
  return map
}

// An attachment shared with a protected note must not bypass that note's lock.
export function assertAttachmentUnlocked(userId: string, url: string) {
  syncDirtyAttachmentRefs(userId)
  const rows = stmt(
    'SELECT page_id FROM page_attachment_refs WHERE user_id = ? AND url = ?'
  ).all(userId, url) as Array<{ page_id: string }>
  for (const row of rows) {
    assertPageUnlocked(row.page_id, userId)
  }
}
