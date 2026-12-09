import { offlineVault } from '../../persistence/vault-crypto.js'
import { assertUnifiedPassword, VAULT_POLICY_ID } from './vault-policy.js'
import { randomUUID } from 'node:crypto'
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
  getOrCreateSyncConfig,
  listActiveSyncServers,
  listPagesUpdatedSince,
  listSyncHistory,
  listTombstonesSince,
  listVaultItemsSince,
  recordTombstone,
  saveSyncConfig,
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
          // Preserve local version in Revision History before overwriting!
          insertPageRevision({
            id: randomUUID(),
            page_id: local.id,
            user_id: userId,
            title: local.title,
            content_json: local.content_json,
            plain_text: local.plain_text,
            reason: 'sync-conflict',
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

  return { applied, conflicts, deleted, uploadsSynced }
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
    syncAssets: !!cfg.sync_assets,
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
  const nextSyncAssets = input.syncAssets !== undefined ? (input.syncAssets ? 1 : 0) : (cfg.sync_assets ?? 0)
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
    nextE2e !== cfg.e2e_enabled ||
    (nextSyncAssets === 1 && !(cfg.sync_assets ?? 0))
  ) {
    lastSyncAt = null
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
  // Optional headless VPS fallback via CATSTUDY_SYNC_PASSWORD env var
  if (!matchedUserId && process.env.CATSTUDY_SYNC_PASSWORD && password === process.env.CATSTUDY_SYNC_PASSWORD) {
    matchedUserId = getFirstUserId()
  }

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
    try { decryptWithPassphrase(JSON.parse(policy.ciphertext_json), password) }
    catch { throw new AppError('A senha do servidor não corresponde à senha que protege as notas sincronizadas. Preserve a senha original do cofre.', 409) }
  }
  assertVaultProtocol(matchedUserId, requestedMode, input.vaultProtocol || 0)
  const token = issueSyncToken(matchedUserId, deviceId, requestedMode, input.vaultProtocol || 0)
  return {
    ok: true,
    protocol: 1,
    vaultProtocol: 1,
    vaultRequired,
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
    knownUploadIds?: string[]
    includeAssets?: boolean
    knownAssetIds?: string[]
  },
  vaultProtocol = 0
) {
  assertVaultProtocol(userId, mode, vaultProtocol)
  const since = typeof input.since === 'string' && input.since ? input.since : null
  const serverTime = now()

  if (mode === 'e2e') {
    const items = listVaultItemsSince(userId, since).map((row) => ({
      entityType: row.entity_type as 'page' | 'upload' | 'asset' | 'meta',
      entityId: row.entity_id,
      ciphertextJson: row.ciphertext_json,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at
    }))
    return { mode: 'e2e' as const, vaultItems: items, serverTime }
  }

  const rows = listPagesUpdatedSince(userId, since)
  const pages = rows.map(serializePageRow)
  const tombstones: SyncTombstonePayload[] = listTombstonesSince(userId, since)
    .filter((t) => t.entity_type === 'page')
    .map((t) => ({ entityType: 'page', entityId: t.entity_id, deletedAt: t.deleted_at }))
  const knownSet = new Set(Array.isArray(input.knownUploadIds) ? input.knownUploadIds : [])
  const neededUploadIds = extractUploadIdsFromPages(rows)
  const uploads = collectUploadsPayload(userId, neededUploadIds, knownSet)
  const assets = input.includeAssets
    ? await collectAssetsPayload(
        userId,
        extractAssetIdsFromPages(rows),
        new Set(Array.isArray(input.knownAssetIds) ? input.knownAssetIds : [])
      )
    : []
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
  assertVaultProtocol(userId, mode, vaultProtocol)
  const serverTime = now()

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

  try {
    // 1. Handshake
    const handshake = await remoteJson<{ token: string; serverTime: string; vaultProtocol?: number; vaultRequired?: boolean }>(
      fetchFn,
      `${serverUrl}/api/sync/handshake`,
      { password, deviceId: cfg.device_id, mode, vaultProtocol: offlineVault.enabled ? 1 : 0 }
    )
    if (offlineVault.enabled && handshake.vaultProtocol !== 1) throw new AppError('Atualize o servidor para sincronizar com a proteção do cofre e a mesma senha.', 409)
    if (handshake.vaultRequired && !offlineVault.enabled) throw new AppError('Ative o cofre local com a mesma senha do sincronizador antes de receber as notas.', 409)
    const token = handshake.token

    // Capture local changes BEFORE pull overwrites anything
    const localChangedRows = listPagesUpdatedSince(userId, prevSyncAt)
    const localTombstones: SyncTombstonePayload[] = listTombstonesSince(userId, prevSyncAt)
      .filter((t) => t.entity_type === 'page')
      .map((t) => ({ entityType: 'page', entityId: t.entity_id, deletedAt: t.deleted_at }))
    const localUploads = listUploads(userId)
    const localUploadIds = localUploads.map((u) => u.id)
    const includeAssets = !!cfg.sync_assets
    const localAssetIds = includeAssets ? Object.keys(workspaceServiceFor(userId).listAssets()) : []
    const localMetaFull = await workspaceServiceFor(userId).library()

    let pulled = 0
    let pushed = 0
    let deleted = 0
    let conflicts = 0
    let uploadsSynced = 0
    let finalServerTime = handshake.serverTime

    if (mode === 'standard') {
      // 2. Pull from server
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
        {
          since: prevSyncAt,
          knownUploadIds: localUploadIds,
          includeAssets,
          knownAssetIds: localAssetIds
        },
        token,
        SYNC_TRANSFER_TIMEOUT_MS
      )

      const pullApplied = await applyIncomingStandardDelta(userId, {
        pages: pullRes.pages || [],
        tombstones: pullRes.tombstones || [],
        uploads: pullRes.uploads || [],
        assets: includeAssets ? pullRes.assets || [] : [],
        libraryMeta: pullRes.libraryMeta,
        lastSyncAt: prevSyncAt
      })
      pulled = pullApplied.applied
      deleted += pullApplied.deleted
      conflicts += pullApplied.conflicts
      uploadsSynced += pullApplied.uploadsSynced

      // 3. Push local changes to server
      const pushPages = localChangedRows.map(serializePageRow)
      const neededUploads = extractUploadIdsFromPages(localChangedRows)
      const pushUploads = collectUploadsPayload(userId, neededUploads, new Set())
      const pushAssets = includeAssets
        ? await collectAssetsPayload(userId, extractAssetIdsFromPages(localChangedRows), new Set())
        : []
      const pushMeta: LibraryMetadata = {}
      for (const row of localChangedRows) {
        if (localMetaFull[row.id]) pushMeta[row.id] = localMetaFull[row.id]
      }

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
          pages: pushPages,
          tombstones: localTombstones,
          uploads: pushUploads,
          assets: pushAssets,
          libraryMeta: pushMeta,
          lastSyncAt: prevSyncAt
        },
        token,
        SYNC_TRANSFER_TIMEOUT_MS
      )
      pushed = pushRes.applied
      conflicts += pushRes.conflicts
      deleted += pushRes.deleted
      uploadsSynced += pushRes.uploadsSynced
      finalServerTime = pushRes.serverTime
    } else {
      // E2E Encrypted Vault Mode (AES-256-GCM)
      const pullRes = await remoteJson<{ vaultItems: SyncVaultPayload[]; serverTime: string }>(
        fetchFn,
        `${serverUrl}/api/sync/pull`,
        { since: prevSyncAt },
        token,
        SYNC_TRANSFER_TIMEOUT_MS
      )

      const decryptedPages: SyncPagePayload[] = []
      const decryptedUploads: SyncUploadPayload[] = []
      const decryptedAssets: SyncAssetPayload[] = []
      const decryptedTombstones: SyncTombstonePayload[] = []
      const decryptedMeta: LibraryMetadata = {}

      for (const item of pullRes.vaultItems || []) {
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
        if (item.entityType === 'asset' && !includeAssets) continue
        let plain: string
        try {
          plain = decryptWithPassphrase(JSON.parse(item.ciphertextJson) as EncryptedEnvelope, password)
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
        } else if (item.entityType === 'upload') {
          decryptedUploads.push(parsed)
        } else if (item.entityType === 'asset') {
          decryptedAssets.push(parsed)
        }
      }

      const pullApplied = await applyIncomingStandardDelta(userId, {
        pages: decryptedPages,
        tombstones: decryptedTombstones,
        uploads: decryptedUploads,
        assets: includeAssets ? decryptedAssets : [],
        libraryMeta: decryptedMeta,
        lastSyncAt: prevSyncAt
      })
      pulled = pullApplied.applied
      deleted += pullApplied.deleted
      conflicts += pullApplied.conflicts
      uploadsSynced += pullApplied.uploadsSynced

      // Encrypt local delta & push
      const vaultOut: SyncVaultPayload[] = []
      if (offlineVault.enabled) vaultOut.push({ entityType: 'meta', entityId: VAULT_POLICY_ID, ciphertextJson: JSON.stringify(encryptWithPassphrase(JSON.stringify({ version: 1, requireLocalVault: true }), password)), updatedAt: now(), deletedAt: null })
      for (const row of localChangedRows) {
        const envelope = encryptWithPassphrase(
          JSON.stringify({
            page: serializePageRow(row),
            meta: localMetaFull[row.id] || null
          }),
          password
        )
        vaultOut.push({
          entityType: 'page',
          entityId: row.id,
          ciphertextJson: JSON.stringify(envelope),
          updatedAt: row.updated_at,
          deletedAt: null
        })
      }
      const neededUploadIds = extractUploadIdsFromPages(localChangedRows)
      for (const up of collectUploadsPayload(userId, neededUploadIds, new Set())) {
        const envelope = encryptWithPassphrase(JSON.stringify(up), password)
        vaultOut.push({
          entityType: 'upload',
          entityId: up.id,
          ciphertextJson: JSON.stringify(envelope),
          updatedAt: up.createdAt,
          deletedAt: null
        })
      }
      if (includeAssets) {
        const neededAssetIds = extractAssetIdsFromPages(localChangedRows)
        for (const asset of await collectAssetsPayload(userId, neededAssetIds, new Set())) {
          const envelope = encryptWithPassphrase(JSON.stringify(asset), password)
          vaultOut.push({
            entityType: 'asset',
            entityId: asset.id,
            ciphertextJson: JSON.stringify(envelope),
            updatedAt: now(),
            deletedAt: null
          })
        }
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

      const pushRes = await remoteJson<{ applied: number; conflicts: number; serverTime: string }>(
        fetchFn,
        `${serverUrl}/api/sync/push`,
        { vaultItems: vaultOut, lastSyncAt: prevSyncAt },
        token,
        SYNC_TRANSFER_TIMEOUT_MS
      )
      pushed = pushRes.applied
      conflicts += pushRes.conflicts
      finalServerTime = pushRes.serverTime
    }

    const summary = `${pushed} enviada(s), ${pulled} recebida(s)${deleted ? `, ${deleted} excluída(s)` : ''}${conflicts ? `, ${conflicts} conflito(s) salvo(s) no Histórico` : ''}${uploadsSynced ? `, ${uploadsSynced} imagem(ns)` : ''}.`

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
  }
}
