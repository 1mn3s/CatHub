import { db, stmt } from '../../persistence/connection.js'
import type { UploadRow } from '../library/repository.js'

export function findUpload(id: string, userId: string) {
  return stmt('SELECT * FROM uploads WHERE id=? AND user_id=?').get(id, userId) as
    | UploadRow
    | undefined
}
export function listUploads(userId: string) {
  return stmt('SELECT * FROM uploads WHERE user_id=? ORDER BY created_at').all(userId) as UploadRow[]
}
export function insertUpload(row: UploadRow) {
  stmt(
    'INSERT INTO uploads(id,user_id,original_name,stored_name,mime,size,created_at) VALUES (?,?,?,?,?,?,?)'
  ).run(row.id, row.user_id, row.original_name, row.stored_name, row.mime, row.size, row.created_at)
}
export function deleteUploadsByIds(userId: string, ids: string[]) {
  if (!ids.length) return 0
  const del = stmt('DELETE FROM uploads WHERE id=? AND user_id=?')
  let count = 0
  db.transaction(() => {
    for (const id of ids) count += del.run(id, userId).changes
  })()
  return count
}
export function listReferencedUploadStrings(userId: string): string[] {
  const texts: string[] = []
  const collect = (sql: string, ...params: unknown[]) => {
    for (const row of stmt(sql).all(...params) as Array<{ t: string | null }>) {
      if (row.t) texts.push(row.t)
    }
  }
  collect('SELECT content_json AS t FROM pages WHERE user_id=?', userId)
  collect('SELECT content_json AS t FROM trashed_pages WHERE user_id=?', userId)
  collect('SELECT content_json AS t FROM note_snapshots WHERE user_id=?', userId)
  collect('SELECT snapshot_json AS t FROM page_revisions WHERE user_id=?', userId)
  collect(
    'SELECT url AS t FROM knowledge_documents WHERE user_id=? AND deleted_at IS NULL',
    userId
  )
  collect(
    'SELECT canonical_url AS t FROM knowledge_documents WHERE user_id=? AND deleted_at IS NULL',
    userId
  )
  collect(
    'SELECT description AS t FROM knowledge_documents WHERE user_id=? AND deleted_at IS NULL',
    userId
  )
  collect(
    'SELECT extracted_text AS t FROM knowledge_documents WHERE user_id=? AND deleted_at IS NULL',
    userId
  )
  collect('SELECT front AS t FROM flashcards WHERE user_id=?', userId)
  collect('SELECT back AS t FROM flashcards WHERE user_id=?', userId)
  collect('SELECT content AS t FROM chat_messages WHERE user_id=?', userId)
  collect('SELECT sources_json AS t FROM chat_message_sources WHERE user_id=?', userId)
  collect(
    'SELECT l.content_json AS t FROM curriculum_lessons l JOIN curriculum_items i ON i.id=l.item_id WHERE i.user_id=?',
    userId
  )
  collect(
    'SELECT r.data_json AS t FROM exercise_revisions r JOIN exercises e ON e.id=r.exercise_id WHERE e.user_id=?',
    userId
  )
  collect('SELECT answer_json AS t FROM exercise_attempts WHERE user_id=?', userId)
  collect(
    'SELECT c.data_json AS t FROM exercise_corrections c JOIN exercise_attempts a ON a.id=c.attempt_id WHERE a.user_id=?',
    userId
  )
  collect(
    'SELECT i.snapshot_json AS t FROM assessment_items i JOIN assessment_runs r ON r.id=i.run_id WHERE r.user_id=?',
    userId
  )
  collect(
    'SELECT i.answer_json AS t FROM assessment_items i JOIN assessment_runs r ON r.id=i.run_id WHERE r.user_id=?',
    userId
  )
  collect(
    'SELECT g.feedback AS t FROM assessment_grades g JOIN assessment_items i ON i.id=g.item_id JOIN assessment_runs r ON r.id=i.run_id WHERE r.user_id=?',
    userId
  )
  return texts
}
