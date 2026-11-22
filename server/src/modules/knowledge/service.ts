import { randomUUID } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import { getPage, parsePage, updatePageRow } from '../library/repository.js'
import { allPages, db, revisions, snapshot, trashed } from './repository.js'
export function active(uid: string, id: string) {
  const p = getPage(id, uid)
  if (!p) throw new AppError('Página não encontrada', 404)
  return p
}
export function expected(actual: string, input: unknown) {
  if (typeof input !== 'string' || actual !== input)
    throw new AppError('A página mudou. Recarregue antes de continuar.', 409)
}
export function history(uid: string, id: string) {
  active(uid, id)
  return revisions(uid, id).map((r) => ({
    id: r.id,
    kind: r.kind,
    createdAt: r.created_at,
    ...JSON.parse(r.snapshot_json),
    content: JSON.parse(JSON.parse(r.snapshot_json).content_json)
  }))
}
export function manual(uid: string, id: string, version: unknown) {
  return db
    .transaction(() => {
      const p = active(uid, id)
      expected(p.updated_at, version)
      return snapshot(p, 'manual')
    })
    .immediate()
}
export function restoreRevision(uid: string, id: string, rid: string, version: unknown) {
  return db
    .transaction(() => {
      const p = active(uid, id)
      expected(p.updated_at, version)
      const r = revisions(uid, id).find((r) => r.id === rid)
      if (!r) throw new AppError('Revisão não encontrada', 404)
      const saved = JSON.parse(r.snapshot_json)
      snapshot(p, 'recovery')
      updatePageRow({
        ...p,
        ...saved,
        updated_at: new Date(Math.max(Date.now(), Date.parse(p.updated_at) + 1)).toISOString()
      })
      return parsePage(active(uid, id))
    })
    .immediate()
}
export function trashPage(uid: string, id: string, version?: unknown) {
  db.transaction(() => {
    const p = active(uid, id)
    if (version !== undefined) expected(p.updated_at, version)
    const pages = allPages(uid),
      ids = new Set([id]),
      batch = randomUUID()
    for (let changed = true; changed;) {
      changed = false
      for (const p of pages)
        if (p.parent_id && ids.has(p.parent_id) && !ids.has(p.id)) {
          ids.add(p.id)
          changed = true
        }
    }
    for (const p of pages)
      if (ids.has(p.id)) {
        snapshot(p, 'trash')
        db.prepare('INSERT OR IGNORE INTO page_trash VALUES(?,?,?,?)').run(
          p.id,
          uid,
          batch,
          new Date().toISOString()
        )
      }
  }).immediate()
}
export function trashList(uid: string) {
  return allPages(uid)
    .filter((p) => trashed(uid, p.id))
    .map((p) => ({ ...parsePage(p), ...trashed(uid, p.id) }))
}
export function recoverTrash(uid: string, id: string) {
  db.transaction(() => {
    const t = trashed(uid, id)
    if (!t) throw new AppError('Página não encontrada na lixeira', 404)
    const batch = trashList(uid).filter((p) => p.batch_id === t.batch_id)
    const ids = new Set(batch.map((p) => p.id))
    for (const p of batch) {
      if (p.parentId && !ids.has(p.parentId) && !getPage(p.parentId, uid))
        db.prepare('UPDATE pages SET parent_id=NULL WHERE id=? AND user_id=?').run(p.id, uid)
      db.prepare('DELETE FROM page_trash WHERE page_id=? AND user_id=?').run(p.id, uid)
    }
  }).immediate()
}
export function purge(uid: string, id: string, confirmation: unknown) {
  if (confirmation !== 'EXCLUIR') throw new AppError('Digite EXCLUIR para confirmar', 400)
  db.transaction(() => {
    const t = trashed(uid, id)
    if (!t) throw new AppError('Página não encontrada na lixeira', 404)
    const ids = new Set([id]),
      pages = allPages(uid)
    for (let changed = true; changed;) {
      changed = false
      for (const p of pages)
        if (p.parent_id && ids.has(p.parent_id) && !ids.has(p.id)) {
          ids.add(p.id)
          changed = true
        }
    }
    if ([...ids].some((id) => !trashed(uid, id)))
      throw new AppError('Subárvore contém páginas ativas', 409)
    for (const pid of ids) db.prepare('DELETE FROM pages WHERE id=? AND user_id=?').run(pid, uid)
  }).immediate()
}
