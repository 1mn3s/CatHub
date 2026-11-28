import { db, stmt } from '../../persistence/connection.js'
import { now } from '../library/repository.js'
import { plainText } from '../../content.js'
import type { RichNode } from '../../content.js'

type ImportedUpload = { id: string; stored: string; name: string; mime: string; size: number }
type ImportedPage = {
  id: string
  parentId: string | null
  title: string
  content: RichNode
  tags: string[]
  pinned: boolean
}
export function insertBackup(
  uid: string,
  uploadRecords: ImportedUpload[],
  pageRecords: ImportedPage[],
  afterInsert: () => void = () => {}
) {
  const insUpload = stmt(
    'INSERT INTO uploads(id,user_id,original_name,stored_name,mime,size,created_at) VALUES(?,?,?,?,?,?,?)'
  )
  const insPage = stmt(
    'INSERT INTO pages(id,user_id,parent_id,title,content_json,plain_text,tags_json,pinned,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)'
  )
  const updParent = stmt('UPDATE pages SET parent_id=? WHERE id=? AND user_id=?')
  db.transaction(() => {
    const date = now()
    for (const item of uploadRecords)
      insUpload.run(item.id, uid, item.name, item.stored, item.mime, item.size, date)
    for (const item of pageRecords)
      insPage.run(
        item.id,
        uid,
        null,
        item.title,
        JSON.stringify(item.content),
        plainText(item.content),
        JSON.stringify(item.tags),
        item.pinned ? 1 : 0,
        date,
        date
      )
    for (const item of pageRecords)
      if (item.parentId && item.parentId !== item.id) updParent.run(item.parentId, item.id, uid)
    afterInsert()
  })()
}
