import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import type { PageRow } from './repository.js'

export type FolderLockRecord = {
  alg: 'scrypt-v1'
  salt: string
  hash: string
}

const HEX_32 = /^[0-9a-f]{32}$/i
const HEX_128 = /^[0-9a-f]{128}$/i

export const DEFAULT_FOLDER_UNLOCK_IDLE_TTL_MS = 30 * 60 * 1000 // 30 minutes of inactivity
const MAX_FAILED_ATTEMPTS = 5
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000 // 15 minutes

let idleTtlMs = DEFAULT_FOLDER_UNLOCK_IDLE_TTL_MS

// Per-session (or local fallback) map of unlocked folderId -> expiresAt timestamp (ms).
const unlockedByScope = new Map<string, Map<string, number>>()
// Rate limit map: `${scopeKey}:${folderId}` -> { count, resetAt }
const failedAttempts = new Map<string, { count: number; resetAt: number }>()
// Request-scoped session key via AsyncLocalStorage
const scopeStorage = new AsyncLocalStorage<string>()

export function sessionScopeKey(token: string): string {
  const digest = createHash('sha256').update(token).digest('hex').slice(0, 32)
  return `session:${digest}`
}

export function runWithFolderLockScope<T>(scopeKey: string, fn: () => T): T {
  return scopeStorage.run(scopeKey, fn)
}

export function resolveFolderLockScope(userId: string): string {
  return scopeStorage.getStore() || `local:${userId}`
}

export function setFolderUnlockIdleTtlMs(ms: number) {
  idleTtlMs = Math.max(1, ms)
}

export function isValidFolderLock(value: unknown): value is FolderLockRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const rec = value as Record<string, unknown>
  return (
    rec.alg === 'scrypt-v1' &&
    typeof rec.salt === 'string' &&
    HEX_32.test(rec.salt) &&
    typeof rec.hash === 'string' &&
    HEX_128.test(rec.hash)
  )
}

export function hashFolderPassword(password: string): FolderLockRecord {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return { alg: 'scrypt-v1', salt, hash }
}

export function verifyFolderPassword(password: string, lock: FolderLockRecord): boolean {
  if (!password || !isValidFolderLock(lock)) return false
  const derived = scryptSync(password, lock.salt, 64)
  const stored = Buffer.from(lock.hash, 'hex')
  if (derived.length !== stored.length) return false
  return timingSafeEqual(derived, stored)
}

export function assertFolderAttemptAllowed(userId: string, folderId: string) {
  const key = `${resolveFolderLockScope(userId)}:${folderId}`
  const now = Date.now()
  const entry = failedAttempts.get(key)
  if (!entry) return
  if (entry.resetAt <= now) {
    failedAttempts.delete(key)
    return
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    throw new AppError(
      'Muitas tentativas incorretas. Aguarde alguns minutos e tente novamente.',
      429
    )
  }
}

export function recordFailedFolderAttempt(userId: string, folderId: string) {
  const key = `${resolveFolderLockScope(userId)}:${folderId}`
  const now = Date.now()
  const entry = failedAttempts.get(key)
  if (!entry || entry.resetAt <= now) {
    failedAttempts.set(key, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS })
    return
  }
  entry.count += 1
}

export function clearFailedFolderAttempts(userId: string, folderId: string) {
  failedAttempts.delete(`${resolveFolderLockScope(userId)}:${folderId}`)
}

export function extractFolderLockFromDoc(doc: unknown): FolderLockRecord | null {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null
  const attrs = (doc as { attrs?: unknown }).attrs
  if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) return null
  const lock = (attrs as Record<string, unknown>).folderLock
  return isValidFolderLock(lock) ? lock : null
}

export function extractFolderLockFromJson(contentJson: string): FolderLockRecord | null {
  try {
    return extractFolderLockFromDoc(JSON.parse(contentJson))
  } catch {
    return null
  }
}

export function stripFolderLockFromDoc<T>(doc: T): T {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return doc
  const record = doc as Record<string, unknown>
  const attrs = record.attrs
  if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) return doc
  if (!('folderLock' in attrs)) return doc
  const nextAttrs = { ...(attrs as Record<string, unknown>) }
  delete nextAttrs.folderLock
  const nextDoc: Record<string, unknown> = { ...record }
  if (Object.keys(nextAttrs).length > 0) nextDoc.attrs = nextAttrs
  else delete nextDoc.attrs
  return nextDoc as T
}

export function withFolderLockOnDoc(
  doc: unknown,
  lock: FolderLockRecord | null
): Record<string, unknown> {
  const base: Record<string, unknown> =
    doc && typeof doc === 'object' && !Array.isArray(doc)
      ? { ...(doc as Record<string, unknown>) }
      : { type: 'doc', content: [{ type: 'paragraph' }] }
  const existingAttrs =
    base.attrs && typeof base.attrs === 'object' && !Array.isArray(base.attrs)
      ? { ...(base.attrs as Record<string, unknown>) }
      : {}
  if (lock) {
    existingAttrs.folderLock = lock
    base.attrs = existingAttrs
  } else {
    delete existingAttrs.folderLock
    if (Object.keys(existingAttrs).length > 0) base.attrs = existingAttrs
    else delete base.attrs
  }
  return base
}

export function getUnlockedFolderIds(userId: string): Set<string> {
  const scopeKey = resolveFolderLockScope(userId)
  const map = unlockedByScope.get(scopeKey)
  if (!map || map.size === 0) return new Set<string>()
  const now = Date.now()
  const active = new Set<string>()
  for (const [folderId, expiresAt] of map.entries()) {
    if (expiresAt <= now) {
      map.delete(folderId)
    } else {
      // Sliding idle expiration: refresh expiry on active use
      map.set(folderId, now + idleTtlMs)
      active.add(folderId)
    }
  }
  if (map.size === 0) unlockedByScope.delete(scopeKey)
  return active
}

export function markFolderUnlocked(userId: string, folderId: string) {
  const scopeKey = resolveFolderLockScope(userId)
  let map = unlockedByScope.get(scopeKey)
  if (!map) {
    map = new Map<string, number>()
    unlockedByScope.set(scopeKey, map)
  }
  map.set(folderId, Date.now() + idleTtlMs)
}

export function markFolderLocked(userId: string, folderId: string) {
  const scopeKey = resolveFolderLockScope(userId)
  const map = unlockedByScope.get(scopeKey)
  if (!map) return
  map.delete(folderId)
  if (map.size === 0) unlockedByScope.delete(scopeKey)
}

export function clearUnlockedFolders(scopeOrUserId?: string) {
  if (!scopeOrUserId) {
    unlockedByScope.clear()
    failedAttempts.clear()
    return
  }
  const keysToDelete = scopeOrUserId.includes(':')
    ? [scopeOrUserId]
    : [scopeOrUserId, `local:${scopeOrUserId}`]
  for (const key of keysToDelete) {
    unlockedByScope.delete(key)
    for (const attemptKey of failedAttempts.keys()) {
      if (attemptKey.startsWith(`${key}:`)) failedAttempts.delete(attemptKey)
    }
  }
}

export type ParentLockNode = {
  id: string
  parent_id: string | null
  locked: boolean
}

/**
 * Walks from `pageId` up through its ancestors and returns the nearest
 * password-locked folder ID that is NOT unlocked in `unlockedIds`.
 */
export function findBlockingLockedFolder(
  pageId: string,
  nodesById: Map<string, ParentLockNode>,
  unlockedIds: Set<string>
): string | null {
  let current: string | null = pageId
  const seen = new Set<string>()
  while (current && !seen.has(current)) {
    seen.add(current)
    const node = nodesById.get(current)
    if (!node) break
    if (node.locked && !unlockedIds.has(node.id)) {
      return node.id
    }
    current = node.parent_id
  }
  return null
}

export function buildLockGraphFromRows(
  rows: Array<Pick<PageRow, 'id' | 'parent_id' | 'content_json'>>
) {
  const map = new Map<string, ParentLockNode>()
  for (const row of rows) {
    map.set(row.id, {
      id: row.id,
      parent_id: row.parent_id,
      locked: extractFolderLockFromJson(row.content_json) !== null
    })
  }
  return map
}
