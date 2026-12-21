import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync } from 'node:fs'
import { db } from '../../persistence/connection.js'
import { UPLOAD_DIR } from '../../config.js'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { normalizeDoc, plainText } from '../../content.js'
import { getPage, insertPageRevision, archivePageToTrash, deletePageRow, now, type PageRow } from '../library/repository.js'
import { stripFolderLockFromDoc } from '../library/folder-lock.js'
import { serializePageRow } from '../sync/service.js'
import { recordHash, type FolderRecord } from '../sync/folder-model.js'
import { hashFileStreamingSync } from '../sync/folder-files.js'
import { recordTombstone, upsertPageExact } from '../sync/repository.js'
import { findUpload, insertUpload } from '../uploads/repository.js'
import { workspaceServiceFor } from '../local-workspace/routes.js'
import type { LibraryMetadata } from '../local-workspace/model.js'
import { allowedImage, extractAttachmentRefs, imageMime, sanitize } from './attachment-policy.js'
import { digest, privateWrite, stableId, stableJson, Staging } from './storage.js'
import { checkLocalJson, checkWireBytes, validateProcessedOperation } from './note-processing.js'
import { defaults, fail, MAX_LOCAL_NOTE_BYTES, MAX_SCAN_BYTES, SyncError, type NoteIssue, type Attachment, type AttachmentRef, type ConfigRow, type Entry, type LocalFile, type Operation, type Policy, type SyncConfig } from './types.js'

export function readConfig(userId: string): ConfigRow {
  const existing = db.prepare('SELECT * FROM github_sync_config WHERE user_id=?').get(userId) as ConfigRow | undefined
  if (existing) return existing
  db.prepare('INSERT OR IGNORE INTO github_sync_config(user_id,device_id) VALUES(?,?)').run(userId, randomUUID())
  return db.prepare('SELECT * FROM github_sync_config WHERE user_id=?').get(userId) as ConfigRow
}
export const settings = (row: ConfigRow): SyncConfig => ({ ...defaults, ...JSON.parse(row.config_json) })
// Durable derived state uses a distinct cache namespace; source notes and the
// confirmed baseline are never used to store pending/error state.
export const issueDestination = (row: ConfigRow) => digest(stableJson({ kind: 'pending-notes-v1', workspace: row.workspace_id, repository: row.repository, branch: row.branch }))
export function saveNoteIssues(row: ConfigRow, issues: Map<string, NoteIssue>) {
  const destination = issueDestination(row)
  db.transaction(() => {
    db.prepare('DELETE FROM github_sync_exports WHERE user_id=? AND destination=?').run(row.user_id, destination)
    const write = db.prepare('INSERT INTO github_sync_exports(user_id,destination,note_id,fingerprint,metadata_json) VALUES(?,?,?,?,?)')
    for (const [id, issue] of issues) write.run(row.user_id, destination, id, 'issue-v1', JSON.stringify(issue))
  })()
}
export function policyFor(userId: string, id: string): Policy {
  return (db.prepare('SELECT policy FROM github_sync_policies WHERE user_id=? AND attachment_id=?').get(userId, id) as { policy: Policy } | undefined)?.policy || 'inherit'
}
export function hasLocalDraft(userId: string, pageId: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM local_page_drafts WHERE user_id=? AND page_id=? LIMIT 1').get(userId, pageId))
}
export type LocalNote = { hash: string; rawHash: string; key: string; parentId: string | null; deleted: boolean }
type InlineMetadata = { mime: string; size: number; name: string; key: string }
type ExportMetadata = { note: LocalNote; refs: [string,AttachmentRef][]; inline: [string,InlineMetadata][] }
export class LocalLibrary {
  readonly stage: Staging
  private inline = new Map<string, InlineMetadata>()
  constructor(readonly userId: string, readonly workspaceId: string, readonly config: SyncConfig, destination = '') { this.stage = new Staging(userId, `${workspaceId}:${destination}`) }
  async metadata() { return workspaceServiceFor(this.userId).library() }
  record(id: string, metadata: LibraryMetadata, knownSize?: number): FolderRecord | undefined {
    const info = knownSize === undefined ? db.prepare('SELECT length(CAST(content_json AS BLOB)) AS size FROM pages WHERE id=? AND user_id=?').get(id, this.userId) as { size: number } | undefined : { size: knownSize }
    if (info && info.size > MAX_LOCAL_NOTE_BYTES) return fail('LOCAL_NOTE_TOO_LARGE', 'Nota excede o limite local de processamento de 24 MiB.', 413)
    // plain_text can duplicate the entire document. Export never needs it.
    const row = db.prepare("SELECT id,user_id,parent_id,title,content_json,tags_json,pinned,created_at,updated_at,'' AS plain_text,0 AS version FROM pages WHERE id=? AND user_id=?").get(id, this.userId) as PageRow | undefined
    if (row) {
      checkLocalJson(row.content_json)
      let page
      try { page = serializePageRow(row) } catch { return fail('INVALID_CONTENT', 'JSON local invalido.') }
      return { kind: 'page', page: { ...page, content: stripFolderLockFromDoc(page.content) }, meta: metadata[id] || null }
    }
    const tomb = db.prepare("SELECT deleted_at FROM sync_tombstones WHERE user_id=? AND entity_type='page' AND entity_id=?").get(this.userId, id) as { deleted_at: string } | undefined
    return tomb ? { kind: 'deleted', id, deletedAt: tomb.deleted_at } : undefined
  }
  async scan(check: () => void, remoteNotes: Record<string,Entry> = {}, progress: (current: number, total: number) => void = () => {}) {
    const count = db.prepare('SELECT count(*) AS n FROM pages WHERE user_id=?').get(this.userId) as { n: number }
    if (count.n > 20000) return fail('LIBRARY_TOO_LARGE', 'GitHub Sync suporta até 20000 notas por biblioteca nesta versão.', 413)
    const meta = await this.metadata(), parents = new Map<string, string | null>(Object.entries(remoteNotes).map(([id,e]) => [id,e.parentId]))
    const versions = new Map<string,unknown>()
    const policyFingerprint = digest(stableJson({ config: this.config, vault: offlineVault.enabled,
      policies: db.prepare('SELECT attachment_id,policy FROM github_sync_policies WHERE user_id=? ORDER BY attachment_id').all(this.userId) }))
    const destination = digest(this.stage.root)
    const cacheRead = db.prepare('SELECT fingerprint,metadata_json FROM github_sync_exports WHERE user_id=? AND destination=? AND note_id=?')
    const cacheWrite = db.prepare('INSERT INTO github_sync_exports(user_id,destination,note_id,fingerprint,metadata_json) VALUES(?,?,?,?,?) ON CONFLICT(user_id,destination,note_id) DO UPDATE SET fingerprint=excluded.fingerprint,metadata_json=excluded.metadata_json')
    let cacheBytes = 0
    const pendingCache: [string,string,string][] = []
    const flushCache = () => { if (!pendingCache.length) return; db.transaction(() => { for (const [id,fingerprint,payload] of pendingCache) cacheWrite.run(this.userId,destination,id,fingerprint,payload) })(); pendingCache.length=0; cacheBytes=0 }
    // Metadata only: never retain the library's note bodies in RAM.
    for (const row of db.prepare('SELECT id,parent_id,version,updated_at FROM pages WHERE user_id=?').iterate(this.userId) as Iterable<{ id: string; parent_id: string | null; version: number; updated_at: string }>) { parents.set(row.id, row.parent_id); versions.set(row.id, row) }
    const excluded = (id: string) => {
      const seen = new Set<string>(); let cursor: string | null = id
      while (cursor && !seen.has(cursor)) { if (this.config.excludedFolderIds.includes(cursor)) return true; seen.add(cursor); cursor = parents.get(cursor) || null }
      return false
    }
    this.inline.clear()
    const inlineCache = new Map<string,string>()
    const issues = new Map<string, NoteIssue>()
    let processedBytes = 0, stagedImageBytes = 0
    const noteRefs = new Map<string, [string,AttachmentRef][]>()
    const refKeys = new Set<string>()
    const reserveRefs = (items: [string,AttachmentRef][]) => {
      const added = items.filter(([key]) => !refKeys.has(key))
      if (refKeys.size + added.length > 20000) return false
      for (const [key] of added) refKeys.add(key)
      return true
    }
    const notes = new Map<string, LocalNote>(), refs = new Map<string, { id: string; kind: 'upload' | 'asset'; video: boolean }>()
    const ids = new Set(parents.keys())
    for (const t of db.prepare("SELECT entity_id,deleted_at FROM sync_tombstones WHERE user_id=? AND entity_type='page'").iterate(this.userId) as Iterable<{ entity_id: string; deleted_at: string }>) { ids.add(t.entity_id); if (!versions.has(t.entity_id)) versions.set(t.entity_id,t) }
    let scanned = 0
    for (const id of ids) {
      progress(++scanned, ids.size)
      if (scanned % 64 === 0) await new Promise<void>(resolve => setImmediate(resolve))
      check(); if (excluded(id)) continue
      const fingerprint = digest(stableJson({ exportVersion: 3, source: versions.get(id), meta: meta[id] || null, policyFingerprint }))
      const cached = cacheRead.get(this.userId,destination,id) as { fingerprint: string; metadata_json: string } | undefined
      if (cached?.fingerprint === fingerprint) {
        try {
          const data = JSON.parse(cached.metadata_json) as ExportMetadata
          const validKey = (key: string) => /^[a-f0-9]{64}$/.test(key) && existsSync(join(this.stage.root,key))
          if (validKey(data.note.key) && data.inline.every(([,m]) => validKey(m.key))) {
            if (!reserveRefs(data.refs)) {
              issues.set(id, { id, state: 'PENDING', code: 'PROCESSING_BUDGET', message: 'Limite agregado de referencias de anexos atingido.' })
              continue
            }
            notes.set(id,data.note)
            noteRefs.set(id,data.refs)
            for (const [key,value] of data.inline) { if (!this.inline.has(key)) stagedImageBytes += value.size; this.inline.set(key,value) }
            continue
          }
        } catch { /* Invalid derived cache: re-export the original SQLite note. */ }
      }
      try {
        const size = (db.prepare('SELECT length(CAST(content_json AS BLOB)) AS size FROM pages WHERE id=? AND user_id=?').get(id, this.userId) as { size: number } | undefined)?.size || 0
        if (size > MAX_LOCAL_NOTE_BYTES) fail('LOCAL_NOTE_TOO_LARGE', 'Nota excede o limite local de processamento de 24 MiB.', 413)
        if (processedBytes + size > MAX_SCAN_BYTES) fail('PROCESSING_BUDGET', 'Limite de processamento da operacao atingido; reprocesse as pendencias.', 413)
        processedBytes += size
        const yieldLarge = async () => {
          if (size >= 256 * 1024) {
            await new Promise<void>(resolve => setImmediate(resolve))
            check()
          }
        }
        const raw = this.record(id, meta, size)
        if (!raw) continue
        await yieldLarge()
        const embedded = new Map<string,InlineMetadata>()
        const record = sanitize(raw, this.config, id => policyFor(this.userId, id), false, 0, (id, mime, bytes) => {
          const name = `image.${({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' } as Record<string,string>)[mime]}`
          let value = this.inline.get(id)
          if (!value) {
            if (this.inline.size >= 20000) fail('PROCESSING_BUDGET', 'Limite agregado de imagens atingido.', 413)
            if (embedded.size >= 10000) fail('INVALID_CONTENT', 'Nota excede o limite de imagens incorporadas.')
            if (stagedImageBytes + bytes.length > this.config.maxAttachmentsTotalMb * 1024 * 1024) fail('PROCESSING_BUDGET', 'Limite agregado de imagens atingido.', 413)
            stagedImageBytes += bytes.length
            value = { mime, name, size: bytes.length, key: this.stage.write(`inline:${id}`, bytes) }
          }
          this.inline.set(id, value); embedded.set(id,value)
          return `/api/uploads/${id}`
        }, inlineCache) as FolderRecord
        await yieldLarge()
        // Include the operation envelope in the exact wire budget. IDs have fixed
        // UUID width; this uses the same operation serializer as the publisher.
        const hash = recordHash(record)
        const op = operation(record, { workspace_id: this.workspaceId, device_id: '00000000-0000-4000-a000-000000000000' } as ConfigRow, hash)
        checkWireBytes(Buffer.byteLength(JSON.stringify(op)))
        await yieldLarge()
        validateProcessedOperation(op)
        await yieldLarge()
        const references = record.kind === 'page' ? [...extractAttachmentRefs(record.page.content)] : []
        if (references.length > 10000) fail('INVALID_CONTENT', 'Nota excede o limite de referencias de anexos.')
        if (!reserveRefs(references)) fail('PROCESSING_BUDGET', 'Limite agregado de referencias de anexos atingido.', 413)
        // Memoized data URLs still need their staging metadata in this note's
        // durable cache, so a restart can load every referenced inline image.
        for (const [, ref] of references) {
          const image = this.inline.get(ref.id)
          if (image) embedded.set(ref.id, image)
        }
        const rawHash = recordHash(raw)
        await yieldLarge()
        const note = { hash, rawHash, key: this.stage.write(`local:${id}`, Buffer.from(JSON.stringify(record))),
          parentId: record.kind === 'page' ? record.page.parentId : null, deleted: record.kind === 'deleted' }
        notes.set(id,note)
        noteRefs.set(id,references)
        const payload = JSON.stringify({ note, refs: references, inline: [...embedded] } satisfies ExportMetadata)
        pendingCache.push([id,fingerprint,payload]); cacheBytes += Buffer.byteLength(payload)
        if (cacheBytes >= 16 * 1024 * 1024) flushCache()
      } catch (error) {
        if (!(error instanceof SyncError) || !['NOTE_TOO_LARGE','LOCAL_NOTE_TOO_LARGE','INVALID_CONTENT','PROCESSING_BUDGET'].includes(error.code)) throw error
        issues.set(id, { id, state: error.code.includes('TOO_LARGE') ? 'TOO_LARGE' : error.code === 'PROCESSING_BUDGET' ? 'PENDING' : 'FAILED', code: error.code, message: error.message })
      }
      // Yield between notes so cancellation and local editor writes are observed.
      await new Promise<void>(resolve => setImmediate(resolve))
    }
    flushCache()
    // A missing/blocked ancestor must not turn its children into orphan uploads.
    let changed = true
    while (changed) {
      changed = false
      for (const [id, parent] of parents) if (parent && issues.has(parent) && !issues.has(id) && !excluded(id)) {
        issues.set(id, { id, state: 'PENDING', code: 'BLOCKED_PARENT', message: 'A pasta ancestral possui uma pendencia.' }); changed = true
      }
      // Keep remote ancestors alive if their local deletion would orphan a
      // blocked remote descendant. Never synthesize tombstones for omissions.
      for (const [id, e] of Object.entries(remoteNotes)) if (issues.has(id) && e.parentId && notes.get(e.parentId)?.deleted && !issues.has(e.parentId)) {
        issues.set(e.parentId, { id: e.parentId, state: 'PENDING', code: 'BLOCKED_CHILD', message: 'Uma nota descendente possui uma pendencia.' }); changed = true
      }
    }
    for (const id of issues.keys()) notes.delete(id)
    // Rebuild from accepted records so failed notes cannot upload orphan assets.
    refs.clear()
    for (const id of notes.keys()) for (const [key, ref] of noteRefs.get(id) || []) refs.set(key, { ...ref, video: ref.video || refs.get(key)?.video || false })
    return { notes, refs, excluded, issues }
  }
  stagedRecord(id: string, note: LocalNote): FolderRecord {
    try {
      const record = JSON.parse(this.stage.read(note.key).toString()) as FolderRecord
      if (recordHash(record) === note.hash && (record.kind === 'page' ? record.page.id : record.id) === id) return record
    } catch { /* Rebuild derived staging from the original on the next run. */ }
    db.prepare('DELETE FROM github_sync_exports WHERE user_id=? AND destination=? AND note_id=?').run(this.userId,digest(this.stage.root),id)
    this.stage.remove(note.key)
    return fail('INVALID_STAGING', 'Uma cópia intermediária foi invalidada. As notas originais estão preservadas; sincronize novamente.')
  }
  async attachment(ref: { id: string; kind: 'upload' | 'asset'; video: boolean }): Promise<{ meta: Attachment; load: () => Buffer } | null> {
    const policy = policyFor(this.userId, ref.id)
    if (ref.video && policy !== 'include') return null
    let name: string, mime: string, size: number, load: () => Buffer
    const embedded = this.inline.get(ref.id)
    if (embedded) {
      const bytes = this.stage.read(embedded.key), hash = digest(bytes)
      const meta: Attachment = { id: ref.id, kind: 'upload', name: embedded.name, mime: embedded.mime, size: embedded.size, hash, path: `cathub/images/${hash}` }
      // Materialize an eligible embedded image without rewriting its source
      // note so a later remote edit can safely use the portable upload URL.
      await this.importImage(meta, bytes)
      return { meta, load: () => this.stage.read(embedded.key) }
    }
    if (ref.kind === 'upload') {
      const upload = findUpload(ref.id, this.userId)
      if (!upload) return null
      name = upload.original_name; mime = upload.mime; size = upload.size
      // Reject non-images and videos using metadata BEFORE touching the file.
      if (!allowedImage({ name, mime, size }, policy, this.config)) return null
      if (basename(upload.stored_name) !== upload.stored_name) return fail('INVALID_PATH', 'Nome interno de upload inválido.')
      const path = join(UPLOAD_DIR, upload.stored_name)
      if (!existsSync(path)) return null
      const stat = lstatSync(path)
      if (stat.isSymbolicLink() || !stat.isFile() || stat.size > this.config.maxImageMb * 1024 * 1024 + 256) return null
      load = () => readFileSync(path)
      const header = Buffer.alloc(64), fd = openSync(path, 'r')
      try { readSync(fd, header, 0, header.length, 0) } finally { closeSync(fd) }
      if (!allowedImage({ name, mime, size }, policy, this.config, header)) return null
      const checked = hashFileStreamingSync(path)
      if (checked.size !== size) return null
      return { meta: { id: ref.id, kind: ref.kind, name: basename(name.replace(/\\/g, '/')), mime, size, hash: checked.sha256, path: `cathub/images/${checked.sha256}` }, load }
    } else {
      const svc = workspaceServiceFor(this.userId), info = svc.listAssets()[ref.id]
      if (!info) return null
      name = info.name; size = info.size
      const ext = name.split('.').pop()?.toLowerCase()
      mime = ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' } as Record<string,string>)[ext || ''] || 'application/octet-stream'
      if (!allowedImage({ name, mime, size }, policy, this.config)) return null
      const actual = await svc.assetInfo(ref.id)
      if (actual.size > this.config.maxImageMb * 1024 * 1024) return null
      const item = await svc.asset(ref.id)
      if (item.bytes.length !== size || !allowedImage({ name, mime, size }, policy, this.config, item.bytes)) return null
      const key = this.stage.write(`attachment:${ref.id}`, item.bytes)
      load = () => this.stage.read(key)
    }
    const bytes = load()
    if (bytes.length !== size || !allowedImage({ name, mime, size }, policy, this.config, bytes)) return null
    const hash = digest(bytes), safeName = basename(name.replace(/\\/g, '/')).replace(/[\x00-\x1f]/g, '')
    return { meta: { ...ref, name: safeName, mime, size, hash, path: `cathub/images/${hash}` }, load }
  }
  describe(ref: AttachmentRef): LocalFile | null {
    const upload = ref.kind === 'upload' ? findUpload(ref.id, this.userId) : undefined
    const asset = ref.kind === 'asset' ? workspaceServiceFor(this.userId).listAssets()[ref.id] : undefined
    const embedded = this.inline.get(ref.id)
    if (!upload && !asset && !embedded) return null
    const name = basename((upload?.original_name || asset?.name || embedded!.name).replace(/\\/g,'/')).replace(/[\x00-\x1f]/g,'').slice(0,250)
    const extension = name.split('.').pop()?.toLowerCase() || ''
    const mime = upload?.mime || embedded?.mime || ({mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',mkv:'video/x-matroska',avi:'video/x-msvideo',m4v:'video/mp4',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp'} as Record<string,string>)[extension] || 'application/octet-stream'
    return { id: ref.id, kind: ref.kind, name, mime, size: upload?.size ?? asset?.size ?? embedded!.size }
  }
  async importImage(a: Attachment, bytes: Buffer) {
    if (digest(bytes) !== a.hash || bytes.length !== a.size || imageMime(bytes) !== a.mime) return fail('INVALID_IMAGE', 'Imagem remota inválida.')
    if (a.kind === 'asset') { await workspaceServiceFor(this.userId).importAsset(a.id, a.name, bytes); return }
    const existing = findUpload(a.id, this.userId)
    if (existing) return // Never replace an existing local attachment silently.
    const storedName = `${randomUUID()}${({ 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' } as Record<string,string>)[a.mime]}`
    // Match the existing upload reader's raw-image storage format.
    privateWrite(join(UPLOAD_DIR, storedName), bytes)
    insertUpload({ id: a.id, user_id: this.userId, original_name: a.name, stored_name: storedName, mime: a.mime, size: a.size, created_at: now() })
  }
  async apply(records: Map<string, string>, expected: Map<string, string>, check: () => void, confirmed: () => void) {
    const meta = await this.metadata(), incomingMeta: LibraryMetadata = {}, stamp = randomUUID()
    // Durable per-record rollback material, including native document content.
    // This backup stays local and is protected by the offline vault when enabled.
    for (const id of records.keys()) {
      const raw = this.record(id, meta)
      this.stage.write(`backup:${stamp}:${id}`, Buffer.from(JSON.stringify({ id, record: raw || null })))
    }
    db.transaction(() => {
      check()
      for (const [id, hash] of expected) {
        if (hasLocalDraft(this.userId, id) || recordHash(this.record(id, meta)) !== hash) {
          return fail('LOCAL_CHANGED', 'Uma nota mudou durante a sincronização. Sua edição foi preservada.')
        }
      }
      for (const [id, key] of records) {
        const record = JSON.parse(this.stage.read(key).toString()) as FolderRecord
        const current = getPage(id, this.userId)
        if (record.kind === 'deleted') {
          if (current) { archivePageToTrash(current, record.deletedAt, meta[id] || null); deletePageRow(id, this.userId) }
          recordTombstone(this.userId, 'page', id, record.deletedAt)
        } else {
          if (current) insertPageRevision({ id: randomUUID(), user_id: this.userId, page_id: id, title: current.title, content_json: current.content_json, plain_text: current.plain_text, reason: 'github-sync-backup', created_at: now() })
          const content = restoreLocalReferences(record.page.content, current ? JSON.parse(current.content_json) : null)
          const doc = normalizeDoc(content), p = record.page
          // Folder passwords belong to this device and never travel remotely.
          const folderLock = current ? JSON.parse(current.content_json).attrs?.folderLock : undefined
          if (folderLock) doc.attrs = { ...doc.attrs, folderLock }
          upsertPageExact({ id, user_id: this.userId, parent_id: null, title: p.title, content_json: JSON.stringify(doc), plain_text: plainText(doc), tags_json: JSON.stringify(p.tags), pinned: p.pinned ? 1 : 0, created_at: p.createdAt, updated_at: p.updatedAt })
          db.prepare("DELETE FROM sync_tombstones WHERE user_id=? AND entity_type='page' AND entity_id=?").run(this.userId, id)
          if (record.meta) incomingMeta[id] = record.meta
        }
      }
      for (const [id, key] of records) {
        const record = JSON.parse(this.stage.read(key).toString()) as FolderRecord
        if (record.kind === 'page') db.prepare('UPDATE pages SET parent_id=? WHERE id=? AND user_id=?').run(record.page.parentId, id, this.userId)
      }
      // Baseline and page writes share a transaction. Metadata replay is
      // idempotent and is recovered using the application journal on restart.
      confirmed()
    })()
    for (const [id, value] of Object.entries(incomingMeta)) { check(); await workspaceServiceFor(this.userId).library({ id, ...value }) }
  }
}
export function restoreLocalReferences(incoming: unknown, original: unknown): unknown {
  const originals = new Map<string,string>()
  const collect = (v: unknown) => {
    if (typeof v === 'string') {
      originals.set(digest(v), v)
      for (const m of v.matchAll(/data:[^,\s]*,[a-z0-9+/=%\s-]+/gi)) originals.set(digest(m[0]), m[0])
    } else if (Array.isArray(v)) v.forEach(collect)
    else if (v && typeof v === 'object') Object.values(v).forEach(collect)
  }
  collect(original)
  const restore = (v: unknown): unknown => {
    if (typeof v === 'string') return v.replace(/cathub-local:([a-f0-9]{64})/g, (match, hash: string) => originals.get(hash) || match)
    if (Array.isArray(v)) return v.map(restore)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k,x]) => [k,restore(x)]))
    return v
  }
  return restore(incoming)
}
export function operation(record: FolderRecord, row: ConfigRow, hash = recordHash(record)): Operation {
  const id = record.kind === 'page' ? record.page.id : record.id
  const revision = stableId(`${row.workspace_id}:${row.device_id}:${id}:${hash}`)
  return { format: 'cathub-folder-operation', version: 1, workspaceId: row.workspace_id!, id: revision,
    deviceId: row.device_id, noteId: id, parents: [], at: record.kind === 'page' ? record.page.updatedAt : record.deletedAt, record, hash }
}
export function entry(op: Operation): Entry { return { hash: op.hash, path: `cathub/notes/${op.noteId}.json`, revision: op.id, deleted: op.record.kind === 'deleted', parentId: op.record.kind === 'page' ? op.record.page.parentId : null,
  attachments: op.record.kind === 'page' ? [...extractAttachmentRefs(op.record.page.content).values()] : [] } }
