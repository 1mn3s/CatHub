import { createHash } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { addPage, editPage } from './service.js'

export function importOfflineNote(userId: string, raw: unknown) {
  const data = raw as { id?: unknown; title?: unknown; body?: unknown; tags?: unknown }
  if (!data || typeof data.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(data.id) ||
      typeof data.body !== 'string' || data.body.length > 500_000 ||
      typeof data.title !== 'string' || data.title.length > 300 ||
      (data.tags !== undefined && (!Array.isArray(data.tags) || data.tags.length > 100 ||
        data.tags.some(t => typeof t !== 'string' || t.length > 100))))
    throw new AppError('Nota offline inválida ou maior que o limite de importação.', 400)
  const tags = [...new Set([...(data.tags as string[] || []), 'offline-mobile'])]
  const body = data.body
  const hash = createHash('sha256').update(JSON.stringify([data.title, data.body, tags])).digest('hex')
  return db.transaction(() => {
    const existing = db.prepare('SELECT payload_hash,page_id FROM offline_note_imports WHERE user_id=? AND source_id=?')
      .get(userId, data.id) as { payload_hash: string; page_id: string } | undefined
    if (existing) {
      if (existing.payload_hash !== hash) throw new AppError('Esta captura já foi importada com outro conteúdo. A cópia offline foi preservada.', 409)
      return { pageId: existing.page_id, alreadyImported: true }
    }
    const page = addPage(userId, { title: data.title || 'Nota offline', content: {
      type: 'doc', content: body.split(/\r?\n/).map(line => ({ type: 'paragraph',
        ...(line ? { content: [{ type: 'text', text: line }] } : {}) }))
    } })
    editPage(page.id, userId, { tags, expectedVersion: page.version })
    db.prepare('INSERT INTO offline_note_imports VALUES(?,?,?,?)').run(userId, data.id, hash, page.id)
    return { pageId: page.id, alreadyImported: false }
  })()
}
