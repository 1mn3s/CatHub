import { createHash } from 'node:crypto'
import type { SyncPagePayload } from './service.js'
import type { LibraryMetadata } from '../local-workspace/model.js'

export type CloudRecord =
  | { kind: 'page'; page: SyncPagePayload; meta: LibraryMetadata[string] | null }
  | { kind: 'deleted'; id: string; deletedAt: string }

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]))
  return value
}
export function cloudRecordHash(record: CloudRecord | undefined): string {
  if (!record) return ''
  // Dates and object key ordering are not edits. Content, hierarchy and folder icons are.
  const value = record.kind === 'deleted' ? { kind: 'deleted', id: record.id }
    : { kind: 'page', page: { ...record.page, createdAt: undefined, updatedAt: undefined }, meta: record.meta }
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
}

export function chooseCloudRecord(local: CloudRecord | undefined, remote: CloudRecord | undefined, base: string) {
  if (!local) return { source: 'remote' as const, conflict: false }
  if (!remote) return { source: 'local' as const, conflict: false }
  const localHash = cloudRecordHash(local), remoteHash = cloudRecordHash(remote)
  if (localHash === remoteHash) return { source: 'same' as const, conflict: false }
  if (localHash === base) return { source: 'remote' as const, conflict: false }
  if (remoteHash === base) return { source: 'local' as const, conflict: false }
  // An offline edit wins over a competing deletion, preserving the written work.
  if (local.kind !== remote.kind) return { source: local.kind === 'page' ? 'local' as const : 'remote' as const, conflict: true }
  const localDate = local.kind === 'page' ? local.page.updatedAt : local.deletedAt
  const remoteDate = remote.kind === 'page' ? remote.page.updatedAt : remote.deletedAt
  return { source: localDate >= remoteDate ? 'local' as const : 'remote' as const, conflict: true }
}
