import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { object } from '../curriculum/validation.js'
import { namespace, validateSource } from './validation.js'
export function exportImportMetadata(user: string) {
  return {
    sources: db
      .prepare(
        'SELECT source_key,external_id,item_id,source_json,baseline_json,imported_at FROM curriculum_import_sources WHERE user_id=?'
      )
      .all(user),
    nodes: db
      .prepare('SELECT source_key,path,item_id FROM curriculum_import_nodes WHERE user_id=?')
      .all(user)
  }
}
export function importImportMetadata(user: string, input: unknown, contexts: Map<string, string>) {
  if (input === undefined) return
  const d = object(input),
    fail = (): never => {
      throw new AppError('Vínculos de importação inválidos no backup', 400)
    }
  if (
    !Array.isArray(d.sources) ||
    d.sources.length > 10000 ||
    !Array.isArray(d.nodes) ||
    d.nodes.length > 50000
  )
    fail()
  const scopes = new Map<string, string>()
  const occupied = (key: string) =>
    db
      .prepare(
        'SELECT 1 FROM curriculum_import_sources WHERE user_id=? AND source_key=? UNION SELECT 1 FROM curriculum_import_nodes WHERE user_id=? AND source_key=? LIMIT 1'
      )
      .get(user, key, user, key)
  const scope = (raw: unknown) => {
    const key = namespace(raw)
    if (scopes.has(key)) return scopes.get(key)!
    let target = key
    while (occupied(target) || [...scopes.values()].includes(target))
      target = `restore-${randomUUID().slice(0, 8)}-${key.slice(0, 80)}`
    scopes.set(key, target)
    return target
  }
  const item = (old: unknown) =>
    old === null ? null : typeof old === 'string' ? contexts.get(old) || fail() : fail()
  for (const r of d.nodes as any[]) {
    const key = scope(r.source_key)
    if (typeof r.path !== 'string' || r.path.length > 2000) fail()
    const path = JSON.parse(r.path)
    if (
      !Array.isArray(path) ||
      !['area', 'subject', 'course', 'module', 'lesson'].includes(path[0]) ||
      path.some((v) => typeof v !== 'string')
    )
      fail()
    const id = item(r.item_id)
    if (
      id &&
      !db
        .prepare('SELECT 1 FROM curriculum_items WHERE id=? AND user_id=? AND kind=?')
        .get(id, user, path[0])
    )
      fail()
    db.prepare('INSERT INTO curriculum_import_nodes VALUES(?,?,?,?)').run(
      user,
      key,
      JSON.stringify(path),
      id
    )
  }
  for (const r of d.sources as any[]) {
    const key = scope(r.source_key)
    if (
      typeof r.source_json !== 'string' ||
      typeof r.baseline_json !== 'string' ||
      typeof r.imported_at !== 'string' ||
      !Number.isFinite(Date.parse(r.imported_at))
    )
      fail()
    const validated = validateSource(JSON.parse(r.source_json))
    if (validated.externalId !== r.external_id) fail()
    const id = item(r.item_id)
    if (
      id &&
      !db
        .prepare("SELECT 1 FROM curriculum_items WHERE id=? AND user_id=? AND kind='topic'")
        .get(id, user)
    )
      fail()
    const baseline = object(JSON.parse(r.baseline_json))
    if (typeof baseline.parentId === 'string')
      baseline.parentId = contexts.get(baseline.parentId) || baseline.parentId
    db.prepare('INSERT INTO curriculum_import_sources VALUES(?,?,?,?,?,?,?)').run(
      user,
      key,
      r.external_id,
      id,
      r.source_json,
      JSON.stringify(baseline),
      r.imported_at
    )
  }
}
