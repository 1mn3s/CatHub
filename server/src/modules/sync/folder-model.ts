import { createHash } from 'node:crypto'
import type { SyncPagePayload } from './service.js'
import type { LibraryMetadata } from '../local-workspace/model.js'
import { normalizeDoc } from '../../content.js'
import { AppError } from '../../http/errors.js'

export type FolderRecord =
  | { kind: 'page'; page: SyncPagePayload; meta: LibraryMetadata[string] | null }
  | { kind: 'deleted'; id: string; deletedAt: string }
export type FolderOperation = {
  format: 'cathub-folder-operation'
  version: 1
  workspaceId: string
  id: string
  deviceId: string
  noteId: string
  parents: string[]
  at: string
  record: FolderRecord
  hash: string
}
export type FolderBaseline = Record<string, { hash: string; heads: string[] }>
export const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const NOTE_ID = /^[a-zA-Z0-9_-]{4,80}$/
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonical(v)])
    )
  return value
}
export function recordHash(record: FolderRecord | undefined) {
  if (!record) return ''
  const value =
    record.kind === 'deleted'
      ? { kind: 'deleted', id: record.id }
      : {
          kind: 'page',
          page: { ...record.page, createdAt: undefined, updatedAt: undefined },
          meta: record.meta
        }
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex')
}
export function operationHash(op: FolderOperation) {
  return createHash('sha256')
    .update(JSON.stringify(canonical(op)))
    .digest('hex')
}
function validDate(value: unknown) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}
export function validateOperation(raw: unknown, workspaceId: string): FolderOperation {
  const op = raw as FolderOperation
  const invalid = () =>
    new AppError(
      'Um arquivo de sincronização está incompleto ou inválido. Aguarde o Drive, OneDrive ou Syncthing concluir a transferência e tente novamente.',
      409
    )
  if (
    !op ||
    op.format !== 'cathub-folder-operation' ||
    op.version !== 1 ||
    op.workspaceId !== workspaceId ||
    !UUID.test(op.id) ||
    !UUID.test(op.deviceId) ||
    typeof op.noteId !== 'string' ||
    !NOTE_ID.test(op.noteId) ||
    ['__proto__', 'constructor', 'prototype'].includes(op.noteId) ||
    !validDate(op.at) ||
    !Array.isArray(op.parents) ||
    op.parents.length > 256 ||
    op.parents.some((p) => !UUID.test(p) || p === op.id) ||
    new Set(op.parents).size !== op.parents.length
  )
    throw invalid()
  const r = op.record
  if (!r || !['page', 'deleted'].includes(r.kind)) throw invalid()
  if (r.kind === 'deleted') {
    if (r.id !== op.noteId || !validDate(r.deletedAt)) throw invalid()
  } else {
    const p = r.page
    if (
      !p ||
      p.id !== op.noteId ||
      typeof p.title !== 'string' ||
      !Array.isArray(p.tags) ||
      p.tags.some((t) => typeof t !== 'string') ||
      typeof p.pinned !== 'boolean' ||
      !validDate(p.createdAt) ||
      !validDate(p.updatedAt) ||
      (p.parentId !== null && (typeof p.parentId !== 'string' || !NOTE_ID.test(p.parentId)))
    )
      throw invalid()
    normalizeDoc(p.content)
    if (r.meta !== null && (typeof r.meta !== 'object' || Array.isArray(r.meta))) throw invalid()
  }
  if (op.hash !== recordHash(r)) throw invalid()
  return op
}

// An append-only causal graph survives asynchronous file arrival and provider
// conflict copies. A deletion is an explicit operation, never a missing file.
export function resolveOperations(operations: FolderOperation[]) {
  const all = new Map<string, FolderOperation>()
  for (const op of operations) {
    const old = all.get(op.id)
    if (old && operationHash(old) !== operationHash(op))
      throw new AppError(
        'Duas versões diferentes usam o mesmo identificador de sincronização. Nenhuma nota foi substituída.',
        409
      )
    all.set(op.id, op)
  }
  const degrees = new Map<string, number>(),
    children = new Map<string, string[]>(),
    blocked = new Set<string>()
  for (const op of all.values()) {
    degrees.set(op.id, op.parents.length)
    for (const parentId of op.parents) {
      const parent = all.get(parentId)
      if (!parent) blocked.add(op.id)
      else if (parent.noteId !== op.noteId)
        throw new AppError(
          'Histórico de pasta inválido: versões de notas diferentes foram ligadas.',
          409
        )
      const list = children.get(parentId) || []
      list.push(op.id)
      children.set(parentId, list)
    }
  }
  const missingQueue = [...blocked]
  for (let i = 0; i < missingQueue.length; i++)
    for (const child of children.get(missingQueue[i]) || []) {
      if (!blocked.has(child)) {
        blocked.add(child)
        missingQueue.push(child)
      }
    }
  const queue = [...all.keys()].filter((id) => degrees.get(id) === 0 && !blocked.has(id)),
    ready = new Map<string, FolderOperation>()
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]
    ready.set(id, all.get(id)!)
    for (const child of children.get(id) || []) {
      const count = degrees.get(child)! - 1
      degrees.set(child, count)
      if (count === 0 && !blocked.has(child)) queue.push(child)
    }
  }
  if (ready.size + blocked.size !== all.size)
    throw new AppError('O histórico de sincronização contém um ciclo inválido.', 409)
  const ancestors = new Set([...ready.values()].flatMap((op) => op.parents))
  const heads = new Map<string, FolderOperation[]>()
  for (const op of ready.values())
    if (!ancestors.has(op.id)) {
      const list = heads.get(op.noteId) || []
      list.push(op)
      heads.set(op.noteId, list)
    }
  for (const list of heads.values())
    list.sort((a, b) => {
      if (a.record.kind !== b.record.kind) return a.record.kind === 'page' ? -1 : 1
      const dateA = a.record.kind === 'page' ? a.record.page.updatedAt : a.record.deletedAt
      const dateB = b.record.kind === 'page' ? b.record.page.updatedAt : b.record.deletedAt
      return Date.parse(dateB) - Date.parse(dateA) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    })
  return { heads, ready, deferred: blocked.size }
}
