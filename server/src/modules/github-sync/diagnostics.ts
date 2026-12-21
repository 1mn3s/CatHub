import type Database from 'better-sqlite3'
import type { FolderRecord } from '../sync/folder-model.js'
import { recordHash } from '../sync/folder-model.js'
import { stripFolderLockFromDoc } from '../library/folder-lock.js'
import { checkLocalJson, checkWireBytes, inspectContent, validateProcessedOperation } from './note-processing.js'
import { defaults, MAX_LOCAL_NOTE_BYTES, MAX_SCAN_BYTES, SyncError, type Operation, type Policy, type SyncConfig } from './types.js'

// SELECT only. No LocalLibrary/Staging, config creation, uploads or export cache.
export async function diagnoseLibrary(database: Database.Database, userId: string, metadata: Record<string, unknown> = {}) {
  const count = database.prepare('SELECT count(*) AS n FROM pages WHERE user_id=?').get(userId) as { n: number }
  if (count.n > 20000) throw new SyncError('Diagnóstico limitado a 20000 notas.', 'LIBRARY_TOO_LARGE', 413)
  const cfg = database.prepare('SELECT config_json,baseline_json FROM github_sync_config WHERE user_id=?').get(userId) as { config_json: string; baseline_json: string } | undefined
  const config: SyncConfig = { ...defaults, ...(cfg ? JSON.parse(cfg.config_json) : {}) }
  const baseline = cfg ? JSON.parse(cfg.baseline_json) as Record<string,string> : {}
  const policies = new Map((database.prepare('SELECT attachment_id,policy FROM github_sync_policies WHERE user_id=?').all(userId) as { attachment_id: string; policy: Policy }[]).map(r => [r.attachment_id, r.policy]))
  const rows = database.prepare('SELECT id,title,parent_id,length(CAST(content_json AS BLOB)) AS rawBytes FROM pages WHERE user_id=?').all(userId) as { id: string; title: string; parent_id: string | null; rawBytes: number }[]
  const parents = new Map(rows.map(r => [r.id, r]))
  const notes = []
  let processed = 0
  for (const info of rows) {
    let cursor = info.parent_id
    const path = [info.title], seen = new Set([info.id])
    while (cursor && !seen.has(cursor)) { seen.add(cursor); const parent = parents.get(cursor); if (!parent) break; path.unshift(parent.title); cursor = parent.parent_id }
    const result = { id: info.id, title: info.title, path, rawBytes: info.rawBytes, estimatedWireBytes: null as number | null,
      embeddedImages: 0, embeddedBytes: 0, duplicateImages: 0, detectedDataUrls: 0, embeddedEncodedBytes: 0, unsupportedDataUrls: 0, attachments: 0, localOnlyPlaceholders: 0, locked: false,
      state: 'PENDING', code: null as string | null, message: null as string | null }
    try {
      if (info.rawBytes > MAX_LOCAL_NOTE_BYTES) throw new SyncError('Nota excede o limite local de 24 MiB.', 'LOCAL_NOTE_TOO_LARGE', 413)
      if (processed + info.rawBytes > MAX_SCAN_BYTES) throw new SyncError('Limite agregado de diagnóstico atingido.', 'PROCESSING_BUDGET', 413)
      processed += info.rawBytes
      const row = database.prepare('SELECT id,parent_id,title,content_json,tags_json,pinned,created_at,updated_at FROM pages WHERE id=? AND user_id=?').get(info.id, userId) as Record<string, any>
      checkLocalJson(row.content_json)
      let content: any
      try { content = JSON.parse(row.content_json) } catch { throw new SyncError('JSON local inválido.', 'INVALID_CONTENT') }
      result.locked = Boolean(content?.attrs?.folderLock)
      let tags: unknown
      try { tags = JSON.parse(row.tags_json) } catch { throw new SyncError('Tags locais inválidas.', 'INVALID_CONTENT') }
      const record = { kind: 'page', page: { id: row.id, parentId: row.parent_id, title: row.title, content: stripFolderLockFromDoc(content), tags, pinned: Boolean(row.pinned), createdAt: row.created_at, updatedAt: row.updated_at }, meta: metadata[info.id] || null } as FolderRecord
      const { content: exported, ...stats } = inspectContent(record, config, id => policies.get(id) || 'inherit')
      Object.assign(result, stats)
      // Fixed-width UUIDs and SHA-256 fields match operation(). Metadata absent
      // from a CLI invocation makes this an estimate; API supplies library meta.
      const uuid = '00000000-0000-4000-a000-000000000000'
      const op: Operation = { format: 'cathub-folder-operation', version: 1, workspaceId: uuid, id: uuid, deviceId: uuid, noteId: info.id, parents: [], at: row.updated_at, record: exported as FolderRecord, hash: recordHash(exported as FolderRecord) }
      result.estimatedWireBytes = Buffer.byteLength(JSON.stringify(op))
      checkWireBytes(result.estimatedWireBytes)
      validateProcessedOperation(op)
      result.state = result.localOnlyPlaceholders ? 'LOCAL_ONLY' : baseline[info.id] === op.hash ? 'SYNCED' : 'PENDING'
      if (result.localOnlyPlaceholders) {
        result.code = 'LOCAL_ONLY_CONTENT'
        result.message = 'A representação exportada usa referências locais para conteúdo excluído por política, formato ou segurança. O original permanece neste dispositivo.'
      }
    } catch (error) {
      if (!(error instanceof SyncError)) throw error
      result.state = error.code.includes('TOO_LARGE') ? 'TOO_LARGE' : 'FAILED'
      result.code = error.code; result.message = error.message
    }
    notes.push(result)
    await new Promise<void>(resolve => setImmediate(resolve))
  }
  return { notes, totalNotes: notes.length, rawBytes: rows.reduce((sum, row) => sum + row.rawBytes, 0), readOnly: true }
}
