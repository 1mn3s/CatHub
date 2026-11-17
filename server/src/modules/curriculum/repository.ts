import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { plainText } from '../../content.js'
import type { RichNode } from '../../content.js'
import type { ItemRow, Kind, ItemValues } from './types.js'

const selection = `SELECT i.*,t.status,t.topic_type,COALESCE(l.plain_text,'') AS search_text
 FROM curriculum_items i LEFT JOIN curriculum_topics t ON t.item_id=i.id
 LEFT JOIN curriculum_lessons l ON l.item_id=i.id`
export type SearchRow = ItemRow & { search_text: string }
export const atomic = <T>(work: () => T): T => db.transaction(work).immediate()
export const rows = (userId: string) =>
  db.prepare(`${selection} WHERE i.user_id=? ORDER BY i.position,i.id`).all(userId) as SearchRow[]
export const row = (userId: string, id: string) =>
  db.prepare(`${selection} WHERE i.user_id=? AND i.id=?`).get(userId, id) as SearchRow | undefined
export const siblings = (userId: string, parentId: string | null) =>
  db
    .prepare(
      'SELECT id FROM curriculum_items WHERE user_id=? AND parent_id IS ? ORDER BY position,id'
    )
    .all(userId, parentId) as { id: string }[]
export function setOrder(userId: string, ids: string[]) {
  const update = db.prepare(
    'UPDATE curriculum_items SET position=?,updated_at=? WHERE id=? AND user_id=?'
  )
  const date = new Date().toISOString()
  ids.forEach((id, index) => update.run(index, date, id, userId))
}
export function insertItem(
  userId: string,
  id: string,
  kind: Kind,
  parentId: string | null,
  position: number,
  values: ItemValues
) {
  const date = new Date().toISOString()
  db.prepare(
    `INSERT INTO curriculum_items(id,user_id,kind,parent_id,title,description,position,priority,difficulty,estimated_minutes,created_at,updated_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    id,
    userId,
    kind,
    parentId,
    values.title,
    values.description,
    position,
    values.priority,
    values.difficulty,
    values.estimatedMinutes,
    date,
    date
  )
  if (kind === 'lesson')
    saveContent(
      userId,
      id,
      values.content || { type: 'doc', content: [{ type: 'paragraph' }] },
      true
    )
  if (kind === 'topic')
    db.prepare(
      'INSERT INTO curriculum_topics(item_id,user_id,status,topic_type) VALUES(?,?,?,?)'
    ).run(id, userId, values.status, values.topicType)
  saveTags(userId, id, values.tags)
}
export function updateItem(userId: string, id: string, values: Partial<ItemValues>) {
  const current = row(userId, id)!
  db.prepare(
    `UPDATE curriculum_items SET title=?,description=?,priority=?,difficulty=?,estimated_minutes=?,updated_at=? WHERE id=? AND user_id=?`
  ).run(
    values.title ?? current.title,
    values.description ?? current.description,
    values.priority ?? current.priority,
    values.difficulty ?? current.difficulty,
    values.estimatedMinutes ?? current.estimated_minutes,
    new Date().toISOString(),
    id,
    userId
  )
  if (values.tags) saveTags(userId, id, values.tags)
  if (current.kind === 'topic')
    db.prepare(
      'UPDATE curriculum_topics SET status=?,topic_type=? WHERE item_id=? AND user_id=?'
    ).run(values.status ?? current.status, values.topicType ?? current.topic_type, id, userId)
  if (values.content) saveContent(userId, id, values.content)
}
export function moveItem(userId: string, id: string, parentId: string | null) {
  db.prepare('UPDATE curriculum_items SET parent_id=?,updated_at=? WHERE id=? AND user_id=?').run(
    parentId,
    new Date().toISOString(),
    id,
    userId
  )
}
export function deleteItem(userId: string, id: string) {
  db.prepare('DELETE FROM curriculum_items WHERE id=? AND user_id=?').run(id, userId)
}
export function allTags(userId: string) {
  return db
    .prepare(
      `SELECT it.item_id,t.name FROM curriculum_item_tags it JOIN curriculum_tags t ON t.id=it.tag_id
 WHERE it.user_id=? ORDER BY t.name`
    )
    .all(userId) as { item_id: string; name: string }[]
}
export function saveTags(userId: string, id: string, tags: string[]) {
  db.prepare('DELETE FROM curriculum_item_tags WHERE item_id=? AND user_id=?').run(id, userId)
  for (const name of tags) {
    db.prepare(
      'INSERT INTO curriculum_tags(id,user_id,name) VALUES(?,?,?) ON CONFLICT(user_id,name) DO NOTHING'
    ).run(randomUUID(), userId, name)
    const tag = db
      .prepare('SELECT id FROM curriculum_tags WHERE user_id=? AND name=?')
      .get(userId, name) as { id: string }
    db.prepare('INSERT INTO curriculum_item_tags(item_id,user_id,tag_id) VALUES(?,?,?)').run(
      id,
      userId,
      tag.id
    )
  }
}
export function content(userId: string, id: string): RichNode | null {
  const value = db
    .prepare('SELECT content_json FROM curriculum_lessons WHERE item_id=? AND user_id=?')
    .get(id, userId) as { content_json: string } | undefined
  return value ? JSON.parse(value.content_json) : null
}
function saveContent(userId: string, id: string, value: RichNode, insert = false) {
  if (insert)
    db.prepare(
      'INSERT INTO curriculum_lessons(item_id,user_id,content_json,plain_text) VALUES(?,?,?,?)'
    ).run(id, userId, JSON.stringify(value), plainText(value))
  else
    db.prepare(
      'UPDATE curriculum_lessons SET content_json=?,plain_text=? WHERE item_id=? AND user_id=?'
    ).run(JSON.stringify(value), plainText(value), id, userId)
}
export function notes(userId: string, id: string) {
  return db
    .prepare(
      `SELECT p.id,p.title FROM curriculum_lesson_notes n JOIN pages p ON p.id=n.page_id
 WHERE n.lesson_id=? AND n.user_id=? AND p.user_id=? ORDER BY p.title`
    )
    .all(id, userId, userId) as { id: string; title: string }[]
}
export function ownedPage(userId: string, id: string) {
  return !!db.prepare('SELECT 1 FROM pages WHERE id=? AND user_id=?').get(id, userId)
}
export function linkNote(userId: string, id: string, pageId: string) {
  db.prepare(
    'INSERT OR IGNORE INTO curriculum_lesson_notes(lesson_id,user_id,page_id) VALUES(?,?,?)'
  ).run(id, userId, pageId)
}
export function unlinkNote(userId: string, id: string, pageId: string) {
  db.prepare(
    'DELETE FROM curriculum_lesson_notes WHERE lesson_id=? AND user_id=? AND page_id=?'
  ).run(id, userId, pageId)
}
