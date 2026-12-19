import { randomUUID } from 'node:crypto'
import { db, stmt } from '../../persistence/connection.js'
import type { PageRow } from '../library/repository.js'
import { now } from '../library/repository.js'

export type SyncRole = 'off' | 'client' | 'server'

export type SyncConfigRow = {
  user_id: string
  role: SyncRole
  device_id: string
  server_url: string
  server_password_hash: string
  client_password_enc: string
  e2e_enabled: number
  e2e_salt: string
  sync_assets: number
  auto_sync_minutes: number
  last_sync_at: string | null
  last_sync_status: string
  last_sync_summary: string
  updated_at: string
}

export type SyncTombstoneRow = {
  user_id: string
  entity_type: string
  entity_id: string
  deleted_at: string
}

export type SyncHistoryRow = {
  id: string
  user_id: string
  direction: string
  status: string
  pushed: number
  pulled: number
  deleted: number
  conflicts: number
  uploads_synced: number
  message: string
  created_at: string
}

export type SyncVaultRow = {
  user_id: string
  entity_type: string
  entity_id: string
  ciphertext_json: string
  updated_at: string
  deleted_at: string | null
}

export function getOrCreateSyncConfig(userId: string): SyncConfigRow {
  const existing = stmt('SELECT * FROM sync_config WHERE user_id=?').get(userId) as
    | SyncConfigRow
    | undefined
  if (existing) return existing
  const deviceId = randomUUID()
  const ts = now()
  stmt(
    `INSERT INTO sync_config
     (user_id, role, device_id, server_url, server_password_hash, client_password_enc, e2e_enabled, e2e_salt, sync_assets, auto_sync_minutes, last_sync_at, last_sync_status, last_sync_summary, updated_at)
     VALUES (?, 'off', ?, '', '', '', 0, '', 0, 0, NULL, 'idle', '', ?)`
  ).run(userId, deviceId, ts)
  return stmt('SELECT * FROM sync_config WHERE user_id=?').get(userId) as SyncConfigRow
}

export function saveSyncConfig(row: SyncConfigRow) {
  stmt(
    `UPDATE sync_config
     SET role=?, server_url=?, server_password_hash=?, client_password_enc=?, e2e_enabled=?, e2e_salt=?,
         sync_assets=?, auto_sync_minutes=?, last_sync_at=?, last_sync_status=?, last_sync_summary=?, updated_at=?
     WHERE user_id=?`
  ).run(
    row.role,
    row.server_url,
    row.server_password_hash,
    row.client_password_enc,
    row.e2e_enabled,
    row.e2e_salt,
    row.sync_assets ?? 0,
    row.auto_sync_minutes,
    row.last_sync_at,
    row.last_sync_status,
    row.last_sync_summary,
    row.updated_at,
    row.user_id
  )
}

export function listActiveSyncServers(): SyncConfigRow[] {
  return stmt("SELECT * FROM sync_config WHERE role='server' AND server_password_hash<>''").all() as SyncConfigRow[]
}

export function listPagesUpdatedSince(userId: string, since: string | null): PageRow[] {
  if (!since) {
    return stmt('SELECT * FROM pages WHERE user_id=? ORDER BY updated_at ASC').all(userId) as PageRow[]
  }
  return stmt('SELECT * FROM pages WHERE user_id=? AND updated_at > ? ORDER BY updated_at ASC').all(
    userId,
    since
  ) as PageRow[]
}

export function listTombstonesSince(userId: string, since: string | null): SyncTombstoneRow[] {
  if (!since) {
    return stmt('SELECT * FROM sync_tombstones WHERE user_id=? ORDER BY deleted_at ASC').all(
      userId
    ) as SyncTombstoneRow[]
  }
  return stmt(
    'SELECT * FROM sync_tombstones WHERE user_id=? AND deleted_at > ? ORDER BY deleted_at ASC'
  ).all(userId, since) as SyncTombstoneRow[]
}

export function getTombstone(
  userId: string,
  entityType: string,
  entityId: string
): SyncTombstoneRow | undefined {
  return stmt(
    'SELECT * FROM sync_tombstones WHERE user_id=? AND entity_type=? AND entity_id=?'
  ).get(userId, entityType, entityId) as SyncTombstoneRow | undefined
}

export function recordTombstone(userId: string, entityType: string, entityId: string, deletedAt: string) {
  stmt(
    'INSERT OR REPLACE INTO sync_tombstones (user_id, entity_type, entity_id, deleted_at) VALUES (?,?,?,?)'
  ).run(userId, entityType, entityId, deletedAt)
}

export function upsertPageExact(row: Omit<PageRow, 'version'> & { version?: number }) {
  const exists = stmt('SELECT 1 FROM pages WHERE id=? AND user_id=?').get(row.id, row.user_id)
  if (exists) {
    stmt(
      `UPDATE pages
       SET parent_id=?, title=?, content_json=?, plain_text=?, tags_json=?, pinned=?, updated_at=?, version=version+1
       WHERE id=? AND user_id=?`
    ).run(
      row.parent_id,
      row.title,
      row.content_json,
      row.plain_text,
      row.tags_json,
      row.pinned,
      row.updated_at,
      row.id,
      row.user_id
    )
    return
  }
  stmt(
    `INSERT INTO pages (id, user_id, parent_id, title, content_json, plain_text, tags_json, pinned, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(
    row.id,
    row.user_id,
    row.parent_id,
    row.title,
    row.content_json,
    row.plain_text,
    row.tags_json,
    row.pinned,
    row.created_at,
    row.updated_at
  )
}

export function addSyncHistory(entry: Omit<SyncHistoryRow, 'id'>) {
  const id = randomUUID()
  stmt(
    `INSERT INTO sync_history
     (id, user_id, direction, status, pushed, pulled, deleted, conflicts, uploads_synced, message, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    id,
    entry.user_id,
    entry.direction,
    entry.status,
    entry.pushed,
    entry.pulled,
    entry.deleted,
    entry.conflicts,
    entry.uploads_synced,
    entry.message,
    entry.created_at
  )
  // Keep history bounded to latest 30 rows per user
  stmt(
    `DELETE FROM sync_history
     WHERE user_id=? AND id NOT IN (
       SELECT id FROM sync_history WHERE user_id=? ORDER BY created_at DESC LIMIT 30
     )`
  ).run(entry.user_id, entry.user_id)
}

export function listSyncHistory(userId: string, limit = 15): SyncHistoryRow[] {
  return stmt('SELECT * FROM sync_history WHERE user_id=? ORDER BY created_at DESC LIMIT ?').all(
    userId,
    limit
  ) as SyncHistoryRow[]
}

export function listVaultItemsSince(userId: string, since: string | null, notesOnly = false): SyncVaultRow[] {
  if (notesOnly) {
    return stmt(`SELECT * FROM sync_vault_items WHERE user_id=?
      AND (entity_type='page' OR (entity_type='meta' AND entity_id='cathub-local-vault-policy-v1'))
      AND (? IS NULL OR updated_at > ?) ORDER BY updated_at ASC`).all(userId, since, since) as SyncVaultRow[]
  }
  if (!since) {
    return stmt('SELECT * FROM sync_vault_items WHERE user_id=? ORDER BY updated_at ASC').all(
      userId
    ) as SyncVaultRow[]
  }
  return stmt(
    'SELECT * FROM sync_vault_items WHERE user_id=? AND updated_at > ? ORDER BY updated_at ASC'
  ).all(userId, since) as SyncVaultRow[]
}

export function upsertVaultItems(userId: string, items: Array<Omit<SyncVaultRow, 'user_id'>>) {
  let applied = 0
  let conflicts = 0
  db.transaction(() => {
    const getExisting = stmt(
      'SELECT * FROM sync_vault_items WHERE user_id=? AND entity_type=? AND entity_id=?'
    )
    const upsert = stmt(
      `INSERT INTO sync_vault_items (user_id, entity_type, entity_id, ciphertext_json, updated_at, deleted_at)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(user_id, entity_type, entity_id) DO UPDATE SET
         ciphertext_json=excluded.ciphertext_json,
         updated_at=excluded.updated_at,
         deleted_at=excluded.deleted_at`
    )
    for (const item of items) {
      const existing = getExisting.get(userId, item.entity_type, item.entity_id) as
        | SyncVaultRow
        | undefined
      if (!existing || item.updated_at >= existing.updated_at) {
        if (existing && item.updated_at === existing.updated_at && item.ciphertext_json !== existing.ciphertext_json) {
          conflicts++
        }
        upsert.run(
          userId,
          item.entity_type,
          item.entity_id,
          item.ciphertext_json,
          item.updated_at,
          item.deleted_at
        )
        applied++
      }
    }
  })()
  return { applied, conflicts }
}

export function getFirstUserId(): string | null {
  const row = stmt('SELECT id FROM users ORDER BY rowid ASC LIMIT 1').get() as { id: string } | undefined
  return row?.id || null
}

export type SyncPeerCursor = {
  lastRemoteSeq: number
  lastLocalSeq: number
}

export function getSyncPeerCursor(
  userId: string,
  serverUrl: string,
  mode: 'standard' | 'e2e'
): SyncPeerCursor {
  const row = stmt(
    'SELECT last_remote_seq, last_local_seq FROM sync_peer_cursors WHERE user_id=? AND server_url=? AND mode=?'
  ).get(userId, serverUrl, mode) as { last_remote_seq: number; last_local_seq: number } | undefined
  return row
    ? { lastRemoteSeq: row.last_remote_seq, lastLocalSeq: row.last_local_seq }
    : { lastRemoteSeq: 0, lastLocalSeq: 0 }
}

export function saveSyncPeerCursor(
  userId: string,
  serverUrl: string,
  mode: 'standard' | 'e2e',
  cursor: SyncPeerCursor
) {
  stmt(
    `INSERT INTO sync_peer_cursors(user_id, server_url, mode, last_remote_seq, last_local_seq, updated_at)
     VALUES (?,?,?,?,?,?)
     ON CONFLICT(user_id, server_url, mode) DO UPDATE SET
       last_remote_seq = excluded.last_remote_seq,
       last_local_seq = excluded.last_local_seq,
       updated_at = excluded.updated_at`
  ).run(userId, serverUrl, mode, cursor.lastRemoteSeq, cursor.lastLocalSeq, now())
}

export function resetSyncPeerCursors(userId: string) {
  stmt('DELETE FROM sync_peer_cursors WHERE user_id=?').run(userId)
}

export function getLatestLocalPageSeq(userId: string): number {
  const row = stmt(
    "SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM sync_change_log WHERE user_id=? AND entity_type='page'"
  ).get(userId) as { maxSeq: number } | undefined
  return row?.maxSeq ?? 0
}

export function listPageChangesAfterSeq(
  userId: string,
  afterSeq: number,
  limit = 100
): { pages: PageRow[]; tombstones: SyncTombstoneRow[]; nextSeq: number; hasMore: boolean } {
  const clampedLimit = Math.max(1, Math.min(200, Math.floor(limit)))
  const entries = stmt(
    `SELECT seq, entity_id, action, updated_at
     FROM sync_change_log
     WHERE user_id=? AND entity_type='page' AND seq > ?
     ORDER BY seq ASC
     LIMIT ?`
  ).all(userId, afterSeq, clampedLimit + 1) as Array<{
    seq: number
    entity_id: string
    action: string
    updated_at: string
  }>
  const hasMore = entries.length > clampedLimit
  const slice = hasMore ? entries.slice(0, clampedLimit) : entries
  const nextSeq = slice.length ? slice[slice.length - 1].seq : afterSeq
  const pages: PageRow[] = []
  const tombstones: SyncTombstoneRow[] = []
  const getPageStmt = stmt('SELECT * FROM pages WHERE id=? AND user_id=?')
  const getTombStmt = stmt(
    "SELECT * FROM sync_tombstones WHERE user_id=? AND entity_type='page' AND entity_id=?"
  )
  for (const entry of slice) {
    if (entry.action === 'delete') {
      const tomb = getTombStmt.get(userId, entry.entity_id) as SyncTombstoneRow | undefined
      tombstones.push(
        tomb || {
          user_id: userId,
          entity_type: 'page',
          entity_id: entry.entity_id,
          deleted_at: entry.updated_at
        }
      )
    } else {
      const page = getPageStmt.get(entry.entity_id, userId) as PageRow | undefined
      if (page) pages.push(page)
    }
  }
  return { pages, tombstones, nextSeq, hasMore }
}

export function listVaultChangesAfterSeq(
  userId: string,
  afterSeq: number,
  limit = 100,
  notesOnly = true
): { vaultItems: SyncVaultRow[]; nextSeq: number; hasMore: boolean } {
  const clampedLimit = Math.max(1, Math.min(200, Math.floor(limit)))
  const sql = notesOnly
    ? `SELECT l.seq, v.*
       FROM sync_change_log l
       JOIN sync_vault_items v
         ON v.user_id = l.user_id
        AND ('vault:' || v.entity_type) = l.entity_type
        AND v.entity_id = l.entity_id
       WHERE l.user_id = ?
         AND l.seq > ?
         AND (v.entity_type = 'page' OR (v.entity_type = 'meta' AND v.entity_id = 'cathub-local-vault-policy-v1'))
       ORDER BY l.seq ASC
       LIMIT ?`
    : `SELECT l.seq, v.*
       FROM sync_change_log l
       JOIN sync_vault_items v
         ON v.user_id = l.user_id
        AND ('vault:' || v.entity_type) = l.entity_type
        AND v.entity_id = l.entity_id
       WHERE l.user_id = ? AND l.seq > ?
       ORDER BY l.seq ASC
       LIMIT ?`
  const rows = stmt(sql).all(userId, afterSeq, clampedLimit + 1) as Array<SyncVaultRow & { seq: number }>
  const hasMore = rows.length > clampedLimit
  const slice = hasMore ? rows.slice(0, clampedLimit) : rows
  const nextSeq = slice.length ? slice[slice.length - 1].seq : afterSeq
  return { vaultItems: slice, nextSeq, hasMore }
}
