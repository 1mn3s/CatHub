import { db } from '../../persistence/connection.js'
import type { UploadRow } from '../library/repository.js'

export function findUpload(id: string, userId: string) {
  return db.prepare('SELECT * FROM uploads WHERE id=? AND user_id=?').get(id, userId) as
    | UploadRow
    | undefined
}
export function listUploads(userId: string) {
  return db
    .prepare('SELECT * FROM uploads WHERE user_id=? ORDER BY created_at')
    .all(userId) as UploadRow[]
}
export function insertUpload(row: UploadRow) {
  db.prepare(
    'INSERT INTO uploads(id,user_id,original_name,stored_name,mime,size,created_at) VALUES (?,?,?,?,?,?,?)'
  ).run(row.id, row.user_id, row.original_name, row.stored_name, row.mime, row.size, row.created_at)
}
