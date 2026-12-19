import { offlineVault } from '../../persistence/vault-crypto.js'
import { assertLegacySyncAllowed } from './provider.js'
import { assertUnifiedPassword, VAULT_POLICY_ID } from './vault-policy.js'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { config, DATA_DIR, UPLOAD_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import {
  detectTailscaleIps,
  readNetworkConfig,
  saveNetworkConfig,
  tailscaleDisplayUrl
} from '../../http/tailscale.js'
import { cleanTags, cleanTitle, normalizeDoc, plainText } from '../../content.js'
import { db } from '../../persistence/connection.js'
import {
  archivePageToTrash,
  deletePageRow,
  getPage,
  insertPageRevision,
  listPages,
  now,
  pruneOldRevisions
} from '../library/repository.js'
import type { PageRow } from '../library/repository.js'
import { findUpload, insertUpload, listUploads } from '../uploads/repository.js'
import { extFromMime, validImage } from '../uploads/validation.js'
import { workspaceServiceFor } from '../local-workspace/routes.js'
import type { LibraryMetadata } from '../local-workspace/model.js'
import {
  decryptWithPassphrase,
  encryptWithPassphrase,
  hashSyncPassword,
  issueSyncToken,
  sealClientPassword,
  unsealClientPassword,
  verifySyncPassword
} from './crypto.js'
import type { EncryptedEnvelope } from './crypto.js'
import {
  addSyncHistory,
  getFirstUserId,
  getLatestLocalPageSeq,
  getOrCreateSyncConfig,
  getSyncPeerCursor,
  getTombstone,
  listActiveSyncServers,
  listPageChangesAfterSeq,
  listPagesUpdatedSince,
  listSyncHistory,
  listTombstonesSince,
  listVaultChangesAfterSeq,
  listVaultItemsSince,
  recordTombstone,
  resetSyncPeerCursors,
  saveSyncConfig,
  saveSyncPeerCursor,
  upsertPageExact,
  upsertVaultItems
} from './repository.js'
import type { SyncRole } from './repository.js'

export type SyncPagePayload = {
  id: string
  parentId: string | null
  title: string
  content: unknown
  tags: string[]
  pinned: boolean
  createdAt: string
  updatedAt: string
}

export type SyncUploadPayload = {
  id: string
  originalName: string
  mime: string
  base64: string
  createdAt: string
}

export type SyncAssetPayload = {
  id: string
  name: string
  base64: string
  size: number
}

export type SyncTombstonePayload = {
  entityType: 'page'
  entityId: string
  deletedAt: string
}

export type SyncVaultPayload = {
  entityType: 'page' | 'upload' | 'asset' | 'meta'
  entityId: string
  ciphertextJson: string
  updatedAt: string
  deletedAt: string | null
}

const UPLOAD_REF_RE = /\/api\/uploads\/([0-9a-f-]{8,64})/gi
const ASSET_REF_RE = /\/api\/workspace\/assets\/([a-z0-9_-]{4,100})/gi
const UUID_SAFE_RE = /^[a-zA-Z0-9_-]{4,80}$/
const MAX_SYNC_ASSET_BYTES = 25 * 1024 * 1024
const MAX_SYNC_ASSETS_BATCH_BYTES = 30 * 1024 * 1024

function extractUploadIdsFromPages(pages: Array<{ content_json?: string; content?: unknown }>): Set<string> {
  const ids = new Set<string>()
  for (const page of pages) {
    const raw =
      typeof page.content_json === 'string' ? page.content_json : JSON.stringify(page.content || '')
    UPLOAD_REF_RE.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = UPLOAD_REF_RE.exec(raw)) !== null) {
      ids.add(match[1])
    }
  }
  return ids
}

function extractAssetIdsFromPages(pages: Array<{ content_json?: string; content?: unknown }>): Set<string> {
  const ids = new Set<string>()
  for (const page of pages) {
    const raw =
      typeof page.content_json === 'string' ? page.content_json : JSON.stringify(page.content || '')
    ASSET_REF_RE.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = ASSET_REF_RE.exec(raw)) !== null) {
      ids.add(match[1])
    }
  }
  return ids
}

function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new AppError('URL do servidor de sincronização inválida.', 400)
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new AppError('A URL do servidor deve usar http:// ou https://.', 400)
  }
  if (url.username || url.password) {
    throw new AppError('Não coloque usuário/senha na URL; use o campo de senha.', 400)
  }
  return url.origin + url.pathname.replace(/\/+$/, '')
}

export function serializePageRow(row: PageRow): SyncPagePayload {
  return {
    id: row.id,
    parentId: row.parent_id,
    title: row.title,
    content: JSON.parse(row.content_json),
    tags: JSON.parse(row.tags_json),
    pinned: !!row.pinned,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function collectUploadsPayload(userId: string, neededIds: Set<string>, knownSet: Set<string>): SyncUploadPayload[] {
  if (!neededIds.size) return []
  const all = listUploads(userId)
  const out: SyncUploadPayload[] = []
  let totalBytes = 0
  for (const row of all) {
    if (!neededIds.has(row.id) || knownSet.has(row.id)) continue
    const filePath = join(UPLOAD_DIR, row.stored_name)
    if (!existsSync(filePath)) continue
    if (totalBytes + row.size > 30 * 1024 * 1024) break
    const buf = readFileSync(filePath)
    totalBytes += buf.length
    out.push({
      id: row.id,
      originalName: row.original_name,
      mime: row.mime,
      base64: buf.toString('base64'),
      createdAt: row.created_at
    })
  }
  return out
}

function importSyncedUploads(userId: string, uploads: SyncUploadPayload[]): number {
  if (!uploads.length) return 0
  mkdirSync(UPLOAD_DIR, { recursive: true })
  let imported = 0
  for (const item of uploads) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !UUID_SAFE_RE.test(item.id) ||
      typeof item.base64 !== 'string' ||
      typeof item.mime !== 'string' ||
      !Object.hasOwn(extFromMime, item.mime) ||
      item.base64.length > 8_000_000
    ) {
      continue
    }
    if (findUpload(item.id, userId)) continue
    const buf = Buffer.from(item.base64, 'base64')
    if (!validImage(buf, item.mime)) continue
    const storedName = `${item.id}${extFromMime[item.mime]}`
    const targetPath = join(UPLOAD_DIR, storedName)
    if (!existsSync(targetPath)) {
      writeFileSync(targetPath, buf)
    }
    insertUpload({
      id: item.id,
      user_id: userId,
      original_name: String(item.originalName || 'imagem').slice(0, 160),
      stored_name: storedName,
      mime: item.mime,
      size: buf.length,
      created_at: typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : now()
    })
    imported++
  }
  return imported
}

async function collectAssetsPayload(
  userId: string,
  neededIds: Set<string>,
  knownSet: Set<string>
): Promise<SyncAssetPayload[]> {
  if (!neededIds.size) return []
  const svc = workspaceServiceFor(userId)
  const index = svc.listAssets()
  const out: SyncAssetPayload[] = []
  let totalBytes = 0
  for (const id of neededIds) {
    if (knownSet.has(id) || !Object.hasOwn(index, id)) continue
    const meta = index[id]
    if (!meta || meta.size > MAX_SYNC_ASSET_BYTES) continue
    if (totalBytes + meta.size > MAX_SYNC_ASSETS_BATCH_BYTES) break
    try {
      const loaded = await svc.asset(id)
      if (loaded.bytes.length > MAX_SYNC_ASSET_BYTES) continue
      totalBytes += loaded.bytes.length
      out.push({
        id,
        name: loaded.name,
        base64: loaded.bytes.toString('base64'),
        size: loaded.bytes.length
      })
    } catch {
      /* ignore missing or unreadable asset */
    }
  }
  return out
}

async function importSyncedAssets(userId: string, assets: SyncAssetPayload[]): Promise<number> {
  if (!assets.length) return 0
  const svc = workspaceServiceFor(userId)
  let imported = 0
  for (const item of assets) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !UUID_SAFE_RE.test(item.id) ||
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      item.name.length > 250 ||
      typeof item.base64 !== 'string' ||
      item.base64.length > 34_000_000
    ) {
      continue
    }
    const buf = Buffer.from(item.base64, 'base64')
    if (buf.length > MAX_SYNC_ASSET_BYTES) continue
    if (await svc.importAsset(item.id, item.name, buf)) imported++
  }
  return imported
}

export async function applyIncomingStandardDelta(
  userId: string,
  input: {
    pages: SyncPagePayload[]
    tombstones: SyncTombstonePayload[]
    uploads: SyncUploadPayload[]
    assets?: SyncAssetPayload[]
    libraryMeta?: LibraryMetadata
    lastSyncAt?: string | null
    preferIncoming?: boolean
    assertUnchanged?: () => void
  }
) {
  const uploadsSynced =
    importSyncedUploads(userId, Array.isArray(input.uploads) ? input.uploads : []) +
    (await importSyncedAssets(userId, Array.isArray(input.assets) ? input.assets : []))
  let applied = 0
  let conflicts = 0
  let deleted = 0
  const appliedIds = new Set<string>()

  const currentMeta = await workspaceServiceFor(userId).library()
  const incomingPages = Array.isArray(input.pages) ? input.pages : []
  const incomingTombstones = Array.isArray(input.tombstones) ? input.tombstones : []

  // First pass: insert/update pages with parentId temporarily safe, then link parents cleanly avoiding cycles.
  const desiredParents = new Map<string, string | null>()

  db.transaction(() => {
    input.assertUnchanged?.()
    for (const remote of incomingPages) {
      if (!remote || typeof remote.id !== 'string' || !UUID_SAFE_RE.test(remote.id)) continue
      const safeDoc = normalizeDoc(remote.content)
      const safeContentJson = JSON.stringify(safeDoc)
      const safePlain = plainText(safeDoc)
      const safeTitle = cleanTitle(remote.title) || 'Sem título'
      const safeTagsJson = JSON.stringify(cleanTags(remote.tags))
      const remoteUpdatedAt = typeof remote.updatedAt === 'string' && remote.updatedAt ? remote.updatedAt : now()
      const remoteCreatedAt = typeof remote.createdAt === 'string' && remote.createdAt ? remote.createdAt : remoteUpdatedAt

      const local = getPage(remote.id, userId)
      if (!local) {
        // Prevent resurrecting a note deleted more recently locally (unless caller explicitly overrides).
        const existingTomb = getTombstone(userId, 'page', remote.id)
        if (!input.preferIncoming && existingTomb && existingTomb.deleted_at >= remoteUpdatedAt) {
          continue
        }
        upsertPageExact({
          id: remote.id,
          user_id: userId,
          parent_id: null,
          title: safeTitle,
          content_json: safeContentJson,
          plain_text: safePlain,
          tags_json: safeTagsJson,
          pinned: remote.pinned ? 1 : 0,
          created_at: remoteCreatedAt,
          updated_at: remoteUpdatedAt
        })
        desiredParents.set(remote.id, typeof remote.parentId === 'string' ? remote.parentId : null)
        appliedIds.add(remote.id)
        applied++
        continue
      }

      const contentDiffers =
        local.title !== safeTitle ||
        local.content_json !== safeContentJson ||
        local.tags_json !== safeTagsJson ||
        local.pinned !== (remote.pinned ? 1 : 0) ||
        (local.parent_id || null) !== (remote.parentId || null)

      if (!contentDiffers) continue

      const bothEditedSinceLastSync =
        !!input.lastSyncAt && local.updated_at > input.lastSyncAt && remoteUpdatedAt > input.lastSyncAt

      if (input.preferIncoming || remoteUpdatedAt >= local.updated_at) {
        if (input.preferIncoming || bothEditedSinceLastSync || (local.content_json !== safeContentJson && local.updated_at !== remoteUpdatedAt)) {
          // Preserve local version in Revision History before overwriting.
          // Tag genuine concurrent edits as 'sync-conflict' and clean fast-forwards as 'sync-auto'.
          insertPageRevision({
            id: randomUUID(),
            page_id: local.id,
            user_id: userId,
            title: local.title,
            content_json: local.content_json,
            plain_text: local.plain_text,
            reason: bothEditedSinceLastSync ? 'sync-conflict' : 'sync-auto',
            created_at: now()
          })
          pruneOldRevisions(local.id, userId)
          if (bothEditedSinceLastSync) conflicts++
        }
        upsertPageExact({
          id: remote.id,
          user_id: userId,
          parent_id: local.parent_id,
          title: safeTitle,
          content_json: safeContentJson,
          plain_text: safePlain,
          tags_json: safeTagsJson,
          pinned: remote.pinned ? 1 : 0,
          created_at: local.created_at,
          updated_at: remoteUpdatedAt
        })
        desiredParents.set(remote.id, typeof remote.parentId === 'string' ? remote.parentId : null)
        appliedIds.add(remote.id)
        applied++
      } else if (bothEditedSinceLastSync) {
        // Local is newer, preserve incoming remote version as conflict snapshot so zero work is lost!
        insertPageRevision({
          id: randomUUID(),
          page_id: local.id,
          user_id: userId,
          title: `${safeTitle} (conflito remoto)`,
          content_json: safeContentJson,
          plain_text: safePlain,
          reason: 'sync-conflict',
          created_at: now()
        })
        pruneOldRevisions(local.id, userId)
        conflicts++
      }
    }

    // Apply parent links safely (skip missing parents or cycles)
    const allPages = listPages(userId)
    const existingIds = new Set(allPages.map((p) => p.id))
    const parentMap = new Map<string, string | null>(allPages.map((p) => [p.id, p.parent_id]))
    for (const [id, parentId] of desiredParents) {
      if (!parentId || parentId === id || !existingIds.has(parentId)) {
        parentMap.set(id, null)
        const cur = getPage(id, userId)
        if (cur && cur.parent_id !== null) {
          upsertPageExact({ ...cur, parent_id: null })
        }
        continue
      }
      // Cycle check
      let cursor: string | null = parentId
      let cyclic = false
      const seen = new Set([id])
      while (cursor) {
        if (seen.has(cursor)) {
          cyclic = true
          break
        }
        seen.add(cursor)
        cursor = parentMap.get(cursor) || null
      }
      const finalParent = cyclic ? null : parentId
      parentMap.set(id, finalParent)
      const cur = getPage(id, userId)
      if (cur && cur.parent_id !== finalParent) {
        upsertPageExact({ ...cur, parent_id: finalParent })
      }
    }

    // Apply deletions (tombstones) — safely archive to Trash before deleting!
    for (const tomb of incomingTombstones) {
      if (!tomb || tomb.entityType !== 'page' || typeof tomb.entityId !== 'string') continue
      const local = getPage(tomb.entityId, userId)
      if (local && (input.preferIncoming || tomb.deletedAt >= local.updated_at)) {
        archivePageToTrash(local, tomb.deletedAt, currentMeta[local.id] || null)
        deletePageRow(local.id, userId)
        recordTombstone(userId, 'page', local.id, tomb.deletedAt)
        deleted++
      } else if (!local) {
        recordTombstone(userId, 'page', tomb.entityId, tomb.deletedAt)
      }
    }
  })()

  // Apply folder/icon metadata for synced pages
  if (input.libraryMeta && typeof input.libraryMeta === 'object') {
    const svc = workspaceServiceFor(userId)
    for (const [id, entry] of Object.entries(input.libraryMeta)) {
      if (!entry || !getPage(id, userId)) continue
      try {
        await svc.library({ id, kind: entry.kind, icon: entry.icon })
      } catch {
        /* ignore invalid icon entries */
      }
    }
  }

  return { applied, conflicts, deleted, uploadsSynced, appliedIds }
}

function getSyncNetworkInfo() {
  const saved = readNetworkConfig(DATA_DIR).tailscaleIp
  const envIp = config.tailscaleIp
  const detectedIps = detectTailscaleIps()
  const activeTarget = saved || envIp || detectedIps[0] || ''
  const remoteReady =
    !config.personalLocal && !['127.0.0.1', '::1', 'localhost'].includes(config.host)
  return {
    mode: config.mode,
    host: config.host,
    port: config.port,
    remoteReady,
    tailscaleIp: saved,
    envTailscaleIp: envIp,
    detectedTailscaleIps: detectedIps,
    suggestedTailscaleUrl: tailscaleDisplayUrl(activeTarget, config.port)
  }
}

export function getSyncStatus(userId: string) {
  const cfg = getOrCreateSyncConfig(userId)
  const pendingChanges =
    cfg.role === 'client'
      ? listPagesUpdatedSince(userId, cfg.last_sync_at).length +
        listTombstonesSince(userId, cfg.last_sync_at).filter((t) => t.entity_type === 'page').length
      : 0
  return {
    role: cfg.role,
    deviceId: cfg.device_id,
    serverUrl: cfg.server_url,
    hasServerPassword: !!cfg.server_password_hash || !!process.env.CATSTUDY_SYNC_PASSWORD,
    hasClientPassword: !!cfg.client_password_enc,
    e2eEnabled: offlineVault.enabled || !!cfg.e2e_enabled,
    syncAssets: false,
    notesOnly: true,
    pausedMethods: ['folder', 'cloud'],
    localVaultEnabled: offlineVault.enabled,
    sameMasterPasswordRequired: requiresLocalVault(userId),
    autoSyncMinutes: 0,
    pendingChanges,
    lastSyncAt: cfg.last_sync_at,
    lastSyncStatus: cfg.last_sync_status,
    lastSyncSummary: cfg.last_sync_summary,
    network: getSyncNetworkInfo(),
    history: listSyncHistory(userId, 12).map((h) => ({
      id: h.id,
      direction: h.direction,
      status: h.status,
      pushed: h.pushed,
      pulled: h.pulled,
      deleted: h.deleted,
      conflicts: h.conflicts,
      uploadsSynced: h.uploads_synced,
      message: h.message,
      createdAt: h.created_at
    }))
  }
}

export function updateSyncNetwork(userId: string, input: { tailscaleIp?: string }) {
  saveNetworkConfig(DATA_DIR, { tailscaleIp: input.tailscaleIp })
  return getSyncStatus(userId)
}

export function updateSyncConfig(
  userId: string,
  input: {
    role?: SyncRole
    serverUrl?: string
    password?: string
    e2eEnabled?: boolean
    syncAssets?: boolean
    autoSyncMinutes?: number
    resetCursor?: boolean
  }
) {
  const cfg = getOrCreateSyncConfig(userId)
  const role: SyncRole =
    input.role && ['off', 'client', 'server'].includes(input.role) ? input.role : cfg.role
  const serverUrl =
    input.serverUrl !== undefined ? normalizeServerUrl(input.serverUrl) : cfg.server_url
  // Notes sync is explicitly requested by the user, including older saved profiles.
  const autoSyncMinutes = 0

  const nextE2e = offlineVault.enabled ? 1 : input.e2eEnabled !== undefined ? (input.e2eEnabled ? 1 : 0) : cfg.e2e_enabled
  const nextSyncAssets = 0
  let serverPasswordHash = cfg.server_password_hash
  let clientPasswordEnc = cfg.client_password_enc
  let lastSyncAt = cfg.last_sync_at

  if (typeof input.password === 'string' && input.password.trim()) {
    const pwd = input.password
    if (role !== 'off') assertUnifiedPassword(pwd)
    if (pwd.length < 4) throw new AppError('A senha de sincronização deve ter pelo menos 4 caracteres.', 400)
    if (role === 'server') {
      const currentMatches = serverPasswordHash ? verifySyncPassword(pwd, serverPasswordHash) : pwd === process.env.CATSTUDY_SYNC_PASSWORD
      if (!currentMatches && (serverPasswordHash || process.env.CATSTUDY_SYNC_PASSWORD) && db.prepare('SELECT 1 FROM sync_vault_items WHERE user_id=? LIMIT 1').get(userId))
        throw new AppError('O servidor possui notas criptografadas com a senha atual. A troca exige migrar essas notas; mantenha a senha atual para preservar o acesso.', 409)
      serverPasswordHash = hashSyncPassword(pwd)
    } else if (role === 'client') {
      clientPasswordEnc = sealClientPassword(pwd, userId, cfg.device_id)
    }
  }

  if (role === 'client' && clientPasswordEnc) assertUnifiedPassword(unsealClientPassword(clientPasswordEnc, userId, cfg.device_id))
  if (role === 'server' && offlineVault.enabled && cfg.role !== 'server' && typeof input.password !== 'string') {
    throw new AppError('Confirme a senha mestra para configurar o servidor de sincronização.', 409)
  }

  if (role === 'client' && !serverUrl) {
    throw new AppError('Informe a URL do servidor de sincronização.', 400)
  }
  if (role === 'client' && !clientPasswordEnc) {
    throw new AppError('Informe a senha de sincronização do servidor.', 400)
  }
  if (role === 'server' && !serverPasswordHash && !process.env.CATSTUDY_SYNC_PASSWORD) {
    throw new AppError('Defina uma senha de sincronização para proteger este servidor.', 400)
  }

  if (
    input.resetCursor ||
    serverUrl !== cfg.server_url ||
    nextE2e !== cfg.e2e_enabled
  ) {
    lastSyncAt = null
    resetSyncPeerCursors(userId)
  }

  saveSyncConfig({
    ...cfg,
    role,
    server_url: serverUrl,
    server_password_hash: serverPasswordHash,
    client_password_enc: clientPasswordEnc,
    e2e_enabled: nextE2e,
    sync_assets: nextSyncAssets,
    auto_sync_minutes: autoSyncMinutes,
    last_sync_at: lastSyncAt,
    updated_at: now()
  })

  return getSyncStatus(userId)
}

function requiresLocalVault(userId: string) {
  return offlineVault.enabled || Boolean(db.prepare("SELECT 1 FROM sync_vault_items WHERE user_id=? AND entity_type='meta' AND entity_id=? AND deleted_at IS NULL").get(userId, VAULT_POLICY_ID))
}
function assertVaultProtocol(userId: string, mode: 'standard' | 'e2e', version: number) {
  if (requiresLocalVault(userId) && (mode !== 'e2e' || version !== 1))
    throw new AppError('Estas notas usam um cofre. Atualize o aplicativo e ative o cofre local com a mesma senha mestra antes de sincronizar.', 409, { vaultSetupRequired: true })
}

// ---- SERVER-SIDE PROTOCOL HANDLERS (called by remote clients) ----

const HANDSHAKE_WINDOW_MS = 15 * 60_000
const HANDSHAKE_MAX_PER_DEVICE = 10
const HANDSHAKE_MAX_GLOBAL = 30
const handshakeAttempts = new Map<string, { count: number; until: number }>()
let globalHandshakeFailures = { count: 0, until: 0 }

export function handleServerHandshake(input: { password?: string; deviceId?: string; mode?: string; vaultProtocol?: number }) {
  assertLegacySyncAllowed()
  const password = typeof input.password === 'string' ? input.password : ''
  const deviceId =
    typeof input.deviceId === 'string' && input.deviceId.trim()
      ? input.deviceId.trim().slice(0, 80)
      : 'remote'
  const requestedMode = input.mode === 'e2e' ? 'e2e' : 'standard'

  const nowMs = Date.now()
  if (handshakeAttempts.size > 200) {
    for (const [k, v] of handshakeAttempts) {
      if (v.until <= nowMs) handshakeAttempts.delete(k)
    }
  }
  if (globalHandshakeFailures.until <= nowMs) {
    globalHandshakeFailures = { count: 0, until: nowMs + HANDSHAKE_WINDOW_MS }
  }
  const existing = handshakeAttempts.get(deviceId)
  if (
    globalHandshakeFailures.count >= HANDSHAKE_MAX_GLOBAL ||
    (existing && existing.until > nowMs && existing.count >= HANDSHAKE_MAX_PER_DEVICE)
  ) {
    throw new AppError(
      'Muitas tentativas de sincronização incorretas. Aguarde 15 minutos antes de tentar novamente.',
      429
    )
  }

  if (!password) throw new AppError('Senha de sincronização obrigatória.', 401)

  // Check active server configs
  let matchedUserId: string | null = null
  for (const srv of listActiveSyncServers()) {
    if (verifySyncPassword(password, srv.server_password_hash)) {
      matchedUserId = srv.user_id
      break
    }
  }
  // Optional headless VPS fallback via CATSTUDY_SYNC_PASSWORD env var (constant-time)
  const envPwd = process.env.CATSTUDY_SYNC_PASSWORD
  if (!matchedUserId && envPwd) {
    const a = Buffer.from(password, 'utf8')
    const b = Buffer.from(envPwd, 'utf8')
    if (a.length === b.length && timingSafeEqual(a, b)) {
      matchedUserId = getFirstUserId()
    }
  }

  if (matchedUserId) assertLegacySyncAllowed(matchedUserId)
  if (!matchedUserId) {
    const active =
      existing && existing.until > nowMs
        ? existing
        : { count: 0, until: nowMs + HANDSHAKE_WINDOW_MS }
    active.count++
    handshakeAttempts.set(deviceId, active)
    globalHandshakeFailures.count++
    throw new AppError('Senha de sincronização incorreta ou servidor de sync desativado.', 401)
  }

  handshakeAttempts.delete(deviceId)
  const vaultRequired = requiresLocalVault(matchedUserId)
  const policy = db.prepare("SELECT ciphertext_json FROM sync_vault_items WHERE user_id=? AND entity_type='meta' AND entity_id=? AND deleted_at IS NULL").get(matchedUserId, VAULT_POLICY_ID) as { ciphertext_json: string } | undefined
  if (policy) {
    try {
      const parsedPolicy = JSON.parse(policy.ciphertext_json) as EncryptedEnvelope
      decryptWithPassphrase(
        parsedPolicy,
        password,
        parsedPolicy.v === 2 ? `meta:${VAULT_POLICY_ID}` : undefined
      )
    } catch {
      throw new AppError('A senha do servidor não corresponde à senha que protege as notas sincronizadas. Preserve a senha original do cofre.', 409)
    }
  }
  assertVaultProtocol(matchedUserId, requestedMode, input.vaultProtocol || 0)
  const token = issueSyncToken(matchedUserId, deviceId, requestedMode, input.vaultProtocol || 0)
  return {
    ok: true,
    protocol: 1,
    notesOnly: true,
    vaultProtocol: 1,
    vaultRequired,
    supportsSeqCursor: true,
    supportsPagination: true,
    supportsE2eV2: true,
    mode: requestedMode,
    token,
    serverTime: now()
  }
}

export async function handleServerPull(
  userId: string,
  mode: 'standard' | 'e2e',
  input: {
    since?: string | null
    afterSeq?: number
    limit?: number
    knownUploadIds?: string[]
    includeAssets?: boolean
    knownAssetIds?: string[]
  },
  vaultProtocol = 0
) {
  assertLegacySyncAllowed(userId)
  assertVaultProtocol(userId, mode, vaultProtocol)
  const since = typeof input.since === 'string' && input.since ? input.since : null
  const useSeq = typeof input.afterSeq === 'number' && Number.isFinite(input.afterSeq) && input.afterSeq >= 0
  const limit = typeof input.limit === 'number' && Number.isFinite(input.limit) ? input.limit : 100
  const serverTime = now()

  if (mode === 'e2e') {
    if (useSeq) {
      const page = listVaultChangesAfterSeq(userId, Math.floor(input.afterSeq!), limit, true)
      const items = page.vaultItems.map((row) => ({
        entityType: row.entity_type as 'page' | 'upload' | 'asset' | 'meta',
        entityId: row.entity_id,
        ciphertextJson: row.ciphertext_json,
        updatedAt: row.updated_at,
        deletedAt: row.deleted_at
      }))
      return {
        mode: 'e2e' as const,
        vaultItems: items,
        nextSeq: page.nextSeq,
        hasMore: page.hasMore,
        serverTime
      }
    }
    const items = listVaultItemsSince(userId, since, true).map((row) => ({
      entityType: row.entity_type as 'page' | 'upload' | 'asset' | 'meta',
      entityId: row.entity_id,
      ciphertextJson: row.ciphertext_json,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at
    }))
    return { mode: 'e2e' as const, vaultItems: items, nextSeq: 0, hasMore: false, serverTime }
  }

  let rows: PageRow[]
  let tombstones: SyncTombstonePayload[]
  let nextSeq = getLatestLocalPageSeq(userId)
  let hasMore = false
  if (useSeq) {
    const batch = listPageChangesAfterSeq(userId, Math.floor(input.afterSeq!), limit)
    rows = batch.pages
    tombstones = batch.tombstones
      .filter((t) => t.entity_type === 'page')
      .map((t) => ({ entityType: 'page' as const, entityId: t.entity_id, deletedAt: t.deleted_at }))
    nextSeq = batch.nextSeq
    hasMore = batch.hasMore
  } else {
    rows = listPagesUpdatedSince(userId, since)
    tombstones = listTombstonesSince(userId, since)
      .filter((t) => t.entity_type === 'page')
      .map((t) => ({ entityType: 'page' as const, entityId: t.entity_id, deletedAt: t.deleted_at }))
  }
  const pages = rows.map(serializePageRow)
  const uploads: SyncUploadPayload[] = []
  const assets: SyncAssetPayload[] = []
  const fullMeta = await workspaceServiceFor(userId).library()
  const libraryMeta: LibraryMetadata = {}
  for (const row of rows) {
    if (fullMeta[row.id]) libraryMeta[row.id] = fullMeta[row.id]
  }

  return {
    mode: 'standard' as const,
    pages,
    tombstones,
    uploads,
    assets,
    libraryMeta,
    nextSeq,
    hasMore,
    serverTime
  }
}

export async function handleServerPush(
  userId: string,
  mode: 'standard' | 'e2e',
  input: {
    pages?: SyncPagePayload[]
    tombstones?: SyncTombstonePayload[]
    uploads?: SyncUploadPayload[]
    assets?: SyncAssetPayload[]
    libraryMeta?: LibraryMetadata
    vaultItems?: SyncVaultPayload[]
    lastSyncAt?: string | null
  },
  vaultProtocol = 0
) {
  assertLegacySyncAllowed(userId)
  assertVaultProtocol(userId, mode, vaultProtocol)
  const serverTime = now()
  if ((input.uploads?.length || 0) > 0 || (input.assets?.length || 0) > 0 ||
      input.vaultItems?.some(item => item.entityType !== 'page' && !(item.entityType === 'meta' && item.entityId === VAULT_POLICY_ID))) {
    throw new AppError('Sincronização aceita somente notas e links. Anexos estão pausados; atualize o aplicativo para enviar somente notas.', 409)
  }

  if (mode === 'e2e') {
    const incoming = Array.isArray(input.vaultItems) ? input.vaultItems : []
    if (incoming.some(item => item.entityType === 'meta' && item.entityId === VAULT_POLICY_ID && (vaultProtocol !== 1 || item.deletedAt || !item.ciphertextJson)))
      throw new AppError('Política de cofre inválida. Atualize todos os dispositivos.', 409)
    const res = upsertVaultItems(
      userId,
      incoming.map((v) => ({
        entity_type: v.entityType,
        entity_id: v.entityId,
        ciphertext_json: v.ciphertextJson,
        updated_at: v.updatedAt || serverTime,
        deleted_at: v.deletedAt ?? null
      }))
    )
    addSyncHistory({
      user_id: userId,
      direction: 'server-receive-e2e',
      status: 'ok',
      pushed: 0,
      pulled: res.applied,
      deleted: 0,
      conflicts: res.conflicts,
      uploads_synced: 0,
      message: `Cofre E2E atualizado (${res.applied} itens).`,
      created_at: serverTime
    })
    return { ok: true, mode: 'e2e' as const, ...res, deleted: 0, uploadsSynced: 0, serverTime }
  }

  const res = await applyIncomingStandardDelta(userId, {
    pages: input.pages || [],
    tombstones: input.tombstones || [],
    uploads: input.uploads || [],
    assets: input.assets || [],
    libraryMeta: input.libraryMeta,
    lastSyncAt: input.lastSyncAt
  })

  addSyncHistory({
    user_id: userId,
    direction: 'server-receive',
    status: 'ok',
    pushed: 0,
    pulled: res.applied,
    deleted: res.deleted,
    conflicts: res.conflicts,
    uploads_synced: res.uploadsSynced,
    message: `Recebidas ${res.applied} notas, ${res.deleted} exclusões, ${res.conflicts} conflito(s).`,
    created_at: serverTime
  })

  return { ok: true, mode: 'standard' as const, ...res, serverTime }
}

// ---- CLIENT-SIDE SYNC RUNNER ----

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

const SYNC_HANDSHAKE_TIMEOUT_MS = 30_000
const SYNC_TRANSFER_TIMEOUT_MS = 10 * 60 * 1000
const activeHttpSync = new Set<string>()

async function remoteJson<T>(
  fetchFn: FetchLike,
  url: string,
  body: unknown,
  token?: string,
  timeoutMs = SYNC_HANDSHAKE_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(body)
    })
    const data = (await res.json().catch(() => ({}))) as { error?: string } & T
    if (!res.ok) {
      const status: 400 | 401 | 403 | 404 | 409 | 413 | 429 =
        res.status === 401
          ? 401
          : res.status === 403
            ? 403
            : res.status === 404
              ? 404
              : res.status === 409
                ? 409
                : res.status === 413
                  ? 413
                  : res.status === 429
                    ? 429
                    : 400
      throw new AppError(data.error || `Servidor remoto respondeu com erro ${res.status}`, status)
    }
    return data
  } catch (err) {
    if (err instanceof AppError) throw err
    throw new AppError(
      'Não foi possível conectar ao servidor de sincronização. Verifique a URL, rede e se o servidor está online.',
      400
    )
  } finally {
    clearTimeout(timeout)
  }
}

export async function testRemoteConnection(
  userId: string,
  override?: { serverUrl?: string; password?: string; e2eEnabled?: boolean },
  fetchFn: FetchLike = fetch
) {
  const cfg = getOrCreateSyncConfig(userId)
  const serverUrl = override?.serverUrl ? normalizeServerUrl(override.serverUrl) : cfg.server_url
  const password =
    override?.password || unsealClientPassword(cfg.client_password_enc, userId, cfg.device_id)
  const mode = (offlineVault.enabled || (override?.e2eEnabled ?? !!cfg.e2e_enabled)) ? 'e2e' : 'standard'
  assertUnifiedPassword(password)

  if (!serverUrl || !password) {
    throw new AppError('Informe a URL do servidor e a senha de sincronização.', 400)
  }

  const res = await remoteJson<{ ok: boolean; protocol: number; serverTime: string; vaultProtocol?: number }>(
    fetchFn,
    `${serverUrl}/api/sync/handshake`,
    { password, deviceId: cfg.device_id, mode, vaultProtocol: offlineVault.enabled ? 1 : 0 }
  )

  if (offlineVault.enabled && res.vaultProtocol !== 1) throw new AppError('Atualize o servidor para sincronizar as notas protegidas pela mesma senha mestra.', 409)
  return { ok: true, protocol: res.protocol, serverTime: res.serverTime, mode }
}

export async function runClientSync(userId: string, fetchFn: FetchLike = fetch) {
  assertLegacySyncAllowed(userId)
  if (activeHttpSync.has(userId)) {
    throw new AppError('Uma sincronização de notas já está em andamento. Aguarde a conclusão.', 409)
  }
  const cfg = getOrCreateSyncConfig(userId)
  if (cfg.role !== 'client') {
    throw new AppError('Configure este dispositivo como Cliente de Sincronização primeiro.', 400)
  }
  const serverUrl = normalizeServerUrl(cfg.server_url)
  const password = unsealClientPassword(cfg.client_password_enc, userId, cfg.device_id)
  if (!serverUrl || !password) {
    throw new AppError('URL do servidor ou senha de sincronização ausente.', 400)
  }

  assertUnifiedPassword(password)
  const mode: 'standard' | 'e2e' = offlineVault.enabled || cfg.e2e_enabled ? 'e2e' : 'standard'
  const prevSyncAt = cfg.last_sync_at
  const peerCursor = getSyncPeerCursor(userId, serverUrl, mode)
  activeHttpSync.add(userId)

  try {
    // 1. Handshake
    const handshake = await remoteJson<{
      protocol?: number
      token: string
      serverTime: string
      vaultProtocol?: number
      vaultRequired?: boolean
      supportsSeqCursor?: boolean
      supportsPagination?: boolean
      supportsE2eV2?: boolean
    }>(
      fetchFn,
      `${serverUrl}/api/sync/handshake`,
      { password, deviceId: cfg.device_id, mode, vaultProtocol: offlineVault.enabled ? 1 : 0 }
    )
    if (handshake.protocol !== undefined && handshake.protocol !== 1) {
      throw new AppError('Protocolo de sincronização incompatível entre os dispositivos.', 409)
    }
    if (offlineVault.enabled && handshake.vaultProtocol !== 1) throw new AppError('Atualize o servidor para sincronizar com a proteção do cofre e a mesma senha.', 409)
    if (handshake.vaultRequired && !offlineVault.enabled) throw new AppError('Ative o cofre local com a mesma senha do sincronizador antes de receber as notas.', 409)
    const token = handshake.token
    const useRemoteSeq = Boolean(handshake.supportsSeqCursor)

    // Capture local changes via monotonic local sequence (immune to clock skew)
    // and version baseline BEFORE pull overwrites anything.
    let localChangedRows: PageRow[] = []
    let localTombstones: SyncTombstonePayload[] = []
    const localSeqBeforePull = getLatestLocalPageSeq(userId)
    if (peerCursor.lastLocalSeq > 0 && prevSyncAt) {
      let cursor = peerCursor.lastLocalSeq
      while (true) {
        const batch = listPageChangesAfterSeq(userId, cursor, 200)
        localChangedRows.push(...batch.pages)
        for (const t of batch.tombstones) {
          if (t.entity_type === 'page') {
            localTombstones.push({ entityType: 'page', entityId: t.entity_id, deletedAt: t.deleted_at })
          }
        }
        cursor = batch.nextSeq
        if (!batch.hasMore) break
      }
    } else {
      localChangedRows = listPagesUpdatedSince(userId, prevSyncAt)
      localTombstones = listTombstonesSince(userId, prevSyncAt)
        .filter((t) => t.entity_type === 'page')
        .map((t) => ({ entityType: 'page', entityId: t.entity_id, deletedAt: t.deleted_at }))
    }

    const initialVersions = new Map<string, number>()
    for (const row of listPages(userId)) {
      initialVersions.set(row.id, row.version)
    }
    const assertLocalUnchanged = (incomingIds: string[]) => {
      for (const id of incomingIds) {
        const cur = getPage(id, userId)
        const expected = initialVersions.get(id)
        if ((cur?.version ?? -1) !== (expected ?? -1)) {
          throw new AppError(
            'Uma nota mudou durante a sincronização. Sua edição local foi preservada; tente novamente.',
            409
          )
        }
      }
    }
    const localMetaFull = await workspaceServiceFor(userId).library()

    let pulled = 0
    let pushed = 0
    let deleted = 0
    let conflicts = 0
    let uploadsSynced = 0
    let finalServerTime = handshake.serverTime
    let nextRemoteSeq = peerCursor.lastRemoteSeq
    const PUSH_BATCH_LIMIT = 50
    const PUSH_BATCH_MAX_BYTES = 3 * 1024 * 1024

    if (mode === 'standard') {
      // 2. Paginated Pull from server
      const allPulledPages: SyncPagePayload[] = []
      const allPulledTombstones: SyncTombstonePayload[] = []
      const allPulledMeta: LibraryMetadata = {}

      if (useRemoteSeq) {
        let remoteAfter = peerCursor.lastRemoteSeq
        for (let pageGuard = 0; pageGuard < 500; pageGuard++) {
          const pullRes = await remoteJson<{
            pages: SyncPagePayload[]
            tombstones: SyncTombstonePayload[]
            uploads: SyncUploadPayload[]
            assets?: SyncAssetPayload[]
            libraryMeta?: LibraryMetadata
            nextSeq?: number
            hasMore?: boolean
            serverTime: string
          }>(
            fetchFn,
            `${serverUrl}/api/sync/pull`,
            { afterSeq: remoteAfter, limit: 100, notesOnly: true, includeAssets: false },
            token,
            SYNC_TRANSFER_TIMEOUT_MS
          )
          allPulledPages.push(...(pullRes.pages || []))
          allPulledTombstones.push(...(pullRes.tombstones || []))
          if (pullRes.libraryMeta) Object.assign(allPulledMeta, pullRes.libraryMeta)
          if (typeof pullRes.nextSeq === 'number' && pullRes.nextSeq >= remoteAfter) {
            remoteAfter = pullRes.nextSeq
            nextRemoteSeq = remoteAfter
          }
          finalServerTime = pullRes.serverTime || finalServerTime
          if (!pullRes.hasMore) break
        }
      } else {
        const pullRes = await remoteJson<{
          pages: SyncPagePayload[]
          tombstones: SyncTombstonePayload[]
          uploads: SyncUploadPayload[]
          assets?: SyncAssetPayload[]
          libraryMeta?: LibraryMetadata
          serverTime: string
        }>(
          fetchFn,
          `${serverUrl}/api/sync/pull`,
          { since: prevSyncAt, notesOnly: true, includeAssets: false },
          token,
          SYNC_TRANSFER_TIMEOUT_MS
        )
        allPulledPages.push(...(pullRes.pages || []))
        allPulledTombstones.push(...(pullRes.tombstones || []))
        if (pullRes.libraryMeta) Object.assign(allPulledMeta, pullRes.libraryMeta)
        finalServerTime = pullRes.serverTime || finalServerTime
      }

      const incomingPageIds = allPulledPages.map((p) => p.id)
      const pullApplied = await applyIncomingStandardDelta(userId, {
        pages: allPulledPages,
        tombstones: allPulledTombstones,
        uploads: [],
        assets: [],
        libraryMeta: allPulledMeta,
        lastSyncAt: prevSyncAt,
        assertUnchanged: () => assertLocalUnchanged(incomingPageIds)
      })
      pulled = pullApplied.applied
      deleted += pullApplied.deleted
      conflicts += pullApplied.conflicts
      uploadsSynced += pullApplied.uploadsSynced

      // 3. Chunked Push of local changes to server (skip notes superseded by pull)
      const rowsToPush = localChangedRows.filter((row) => !pullApplied.appliedIds.has(row.id))
      const pageBatches: Array<{ pages: SyncPagePayload[]; meta: LibraryMetadata }> = []
      let curPages: SyncPagePayload[] = []
      let curMeta: LibraryMetadata = {}
      let curBytes = 0
      for (const row of rowsToPush) {
        const serialized = serializePageRow(row)
        const approxSize = row.content_json.length + row.title.length + 256
        if (curPages.length > 0 && (curPages.length >= PUSH_BATCH_LIMIT || curBytes + approxSize > PUSH_BATCH_MAX_BYTES)) {
          pageBatches.push({ pages: curPages, meta: curMeta })
          curPages = []
          curMeta = {}
          curBytes = 0
        }
        curPages.push(serialized)
        if (localMetaFull[row.id]) curMeta[row.id] = localMetaFull[row.id]
        curBytes += approxSize
      }
      if (curPages.length > 0) pageBatches.push({ pages: curPages, meta: curMeta })

      if (pageBatches.length === 0 && localTombstones.length === 0) {
        // Send a lightweight empty push only when no remote seq cursor exists (preserves legacy server history behavior)
        if (!useRemoteSeq) {
          const pushRes = await remoteJson<{
            applied: number
            conflicts: number
            deleted: number
            uploadsSynced: number
            serverTime: string
          }>(
            fetchFn,
            `${serverUrl}/api/sync/push`,
            { pages: [], tombstones: [], uploads: [], assets: [], libraryMeta: {}, lastSyncAt: prevSyncAt },
            token,
            SYNC_TRANSFER_TIMEOUT_MS
          )
          finalServerTime = pushRes.serverTime
        }
      } else {
        const batchesToSend = pageBatches.length ? pageBatches : [{ pages: [], meta: {} }]
        for (let i = 0; i < batchesToSend.length; i++) {
          const batch = batchesToSend[i]
          const batchTombs = i === batchesToSend.length - 1 ? localTombstones : []
          const pushRes = await remoteJson<{
            applied: number
            conflicts: number
            deleted: number
            uploadsSynced: number
            serverTime: string
          }>(
            fetchFn,
            `${serverUrl}/api/sync/push`,
            {
              pages: batch.pages,
              tombstones: batchTombs,
              uploads: [],
              assets: [],
              libraryMeta: batch.meta,
              lastSyncAt: prevSyncAt
            },
            token,
            SYNC_TRANSFER_TIMEOUT_MS
          )
          pushed += pushRes.applied
          conflicts += pushRes.conflicts
          deleted += pushRes.deleted
          uploadsSynced += pushRes.uploadsSynced
          finalServerTime = pushRes.serverTime
        }
      }
    } else {
      // E2E Encrypted Vault Mode (AES-256-GCM v2 with HKDF + AAD + session-cached KDF)
      const allVaultItems: SyncVaultPayload[] = []
      if (useRemoteSeq) {
        let remoteAfter = peerCursor.lastRemoteSeq
        for (let pageGuard = 0; pageGuard < 500; pageGuard++) {
          const pullRes = await remoteJson<{
            vaultItems: SyncVaultPayload[]
            nextSeq?: number
            hasMore?: boolean
            serverTime: string
          }>(
            fetchFn,
            `${serverUrl}/api/sync/pull`,
            { afterSeq: remoteAfter, limit: 100 },
            token,
            SYNC_TRANSFER_TIMEOUT_MS
          )
          allVaultItems.push(...(pullRes.vaultItems || []))
          if (typeof pullRes.nextSeq === 'number' && pullRes.nextSeq >= remoteAfter) {
            remoteAfter = pullRes.nextSeq
            nextRemoteSeq = remoteAfter
          }
          finalServerTime = pullRes.serverTime || finalServerTime
          if (!pullRes.hasMore) break
        }
      } else {
        const pullRes = await remoteJson<{ vaultItems: SyncVaultPayload[]; serverTime: string }>(
          fetchFn,
          `${serverUrl}/api/sync/pull`,
          { since: prevSyncAt },
          token,
          SYNC_TRANSFER_TIMEOUT_MS
        )
        allVaultItems.push(...(pullRes.vaultItems || []))
        finalServerTime = pullRes.serverTime || finalServerTime
      }

      const decryptedPages: SyncPagePayload[] = []
      const decryptedTombstones: SyncTombstonePayload[] = []
      const decryptedMeta: LibraryMetadata = {}

      for (const item of allVaultItems) {
        if (item.deletedAt) {
          if (item.entityType === 'page') {
            decryptedTombstones.push({
              entityType: 'page',
              entityId: item.entityId,
              deletedAt: item.deletedAt
            })
          }
          continue
        }
        if (!item.ciphertextJson) continue
        if (item.entityType !== 'page' && !(item.entityType === 'meta' && item.entityId === VAULT_POLICY_ID)) continue
        let plain: string
        try {
          const parsedEnv = JSON.parse(item.ciphertextJson) as EncryptedEnvelope
          const expectedAad = parsedEnv.v === 2 ? `${item.entityType}:${item.entityId}` : undefined
          plain = decryptWithPassphrase(parsedEnv, password, expectedAad)
        } catch {
          throw new AppError(
            'Não foi possível decifrar os dados E2E do servidor. Verifique se a senha E2E é exatamente a mesma usada nos outros dispositivos.',
            400
          )
        }
        const parsed = JSON.parse(plain)
        if (item.entityType === 'page') {
          decryptedPages.push(parsed.page)
          if (parsed.meta) decryptedMeta[item.entityId] = parsed.meta
        }
      }

      const pullApplied = await applyIncomingStandardDelta(userId, {
        pages: decryptedPages,
        tombstones: decryptedTombstones,
        uploads: [],
        assets: [],
        libraryMeta: decryptedMeta,
        lastSyncAt: prevSyncAt,
        assertUnchanged: () => assertLocalUnchanged(decryptedPages.map((p) => p.id))
      })
      pulled = pullApplied.applied
      deleted += pullApplied.deleted
      conflicts += pullApplied.conflicts
      uploadsSynced += pullApplied.uploadsSynced

      // Encrypt local delta using a single session salt (1 scrypt derivation per sync, AAD bound per item)
      const sessionSalt = randomBytes(16).toString('hex')
      const vaultOut: SyncVaultPayload[] = []
      if (offlineVault.enabled && !handshake.vaultRequired) {
        vaultOut.push({
          entityType: 'meta',
          entityId: VAULT_POLICY_ID,
          ciphertextJson: JSON.stringify(
            encryptWithPassphrase(
              JSON.stringify({ version: 1, requireLocalVault: true }),
              password,
              sessionSalt,
              `meta:${VAULT_POLICY_ID}`
            )
          ),
          updatedAt: now(),
          deletedAt: null
        })
      }
      for (const row of localChangedRows) {
        if (pullApplied.appliedIds.has(row.id)) continue
        const envelope = encryptWithPassphrase(
          JSON.stringify({
            page: serializePageRow(row),
            meta: localMetaFull[row.id] || null
          }),
          password,
          sessionSalt,
          `page:${row.id}`
        )
        vaultOut.push({
          entityType: 'page',
          entityId: row.id,
          ciphertextJson: JSON.stringify(envelope),
          updatedAt: row.updated_at,
          deletedAt: null
        })
      }
      for (const tomb of localTombstones) {
        vaultOut.push({
          entityType: 'page',
          entityId: tomb.entityId,
          ciphertextJson: '',
          updatedAt: tomb.deletedAt,
          deletedAt: tomb.deletedAt
        })
      }

      // Push E2E vault items in bounded batches
      const vaultBatches: SyncVaultPayload[][] = []
      let curVault: SyncVaultPayload[] = []
      let curBytes = 0
      for (const item of vaultOut) {
        const approxSize = item.ciphertextJson.length + 256
        if (curVault.length > 0 && (curVault.length >= PUSH_BATCH_LIMIT || curBytes + approxSize > PUSH_BATCH_MAX_BYTES)) {
          vaultBatches.push(curVault)
          curVault = []
          curBytes = 0
        }
        curVault.push(item)
        curBytes += approxSize
      }
      if (curVault.length > 0) vaultBatches.push(curVault)

      for (const batch of vaultBatches) {
        const pushRes = await remoteJson<{ applied: number; conflicts: number; serverTime: string }>(
          fetchFn,
          `${serverUrl}/api/sync/push`,
          { vaultItems: batch, lastSyncAt: prevSyncAt },
          token,
          SYNC_TRANSFER_TIMEOUT_MS
        )
        pushed += pushRes.applied
        conflicts += pushRes.conflicts
        finalServerTime = pushRes.serverTime
      }
    }

    const summary = `${pushed} enviada(s), ${pulled} recebida(s)${deleted ? `, ${deleted} excluída(s)` : ''}${conflicts ? `, ${conflicts} conflito(s) salvo(s) no Histórico` : ''}${uploadsSynced ? `, ${uploadsSynced} imagem(ns)` : ''}.`

    const nextLocalSeq = Math.max(localSeqBeforePull, getLatestLocalPageSeq(userId))
    saveSyncPeerCursor(userId, serverUrl, mode, {
      lastRemoteSeq: nextRemoteSeq,
      lastLocalSeq: nextLocalSeq
    })

    saveSyncConfig({
      ...cfg,
      last_sync_at: finalServerTime,
      last_sync_status: 'ok',
      last_sync_summary: summary,
      updated_at: now()
    })

    addSyncHistory({
      user_id: userId,
      direction: mode === 'e2e' ? 'client-e2e' : 'client',
      status: 'ok',
      pushed,
      pulled,
      deleted,
      conflicts,
      uploads_synced: uploadsSynced,
      message: summary,
      created_at: now()
    })

    return {
      ok: true,
      mode,
      pushed,
      pulled,
      deleted,
      conflicts,
      uploadsSynced,
      serverTime: finalServerTime,
      summary
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha na sincronização.'
    saveSyncConfig({
      ...cfg,
      last_sync_status: 'error',
      last_sync_summary: msg,
      updated_at: now()
    })
    addSyncHistory({
      user_id: userId,
      direction: mode === 'e2e' ? 'client-e2e' : 'client',
      status: 'error',
      pushed: 0,
      pulled: 0,
      deleted: 0,
      conflicts: 0,
      uploads_synced: 0,
      message: msg,
      created_at: now()
    })
    throw err
  } finally {
    activeHttpSync.delete(userId)
  }
}
