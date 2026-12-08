import { syncFolderModules } from './folder-module-sync.js'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { db } from '../../persistence/connection.js'
import { config, UPLOAD_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { cleanTitle, normalizeDoc, plainText } from '../../content.js'
import {
  getPage,
  insertPageRevision,
  listPages,
  now,
  pruneOldRevisions
} from '../library/repository.js'
import { findUpload, insertUpload, listUploads } from '../uploads/repository.js'
import { extFromMime, maxImage, validImage } from '../uploads/validation.js'
import { workspaceServiceFor } from '../local-workspace/routes.js'
import type { LibraryMetadata } from '../local-workspace/model.js'
import { applyIncomingStandardDelta, serializePageRow } from './service.js'
import { listTombstonesSince, upsertPageExact } from './repository.js'
import {
  appendFolderOperation,
  archiveCompactedOperations,
  clearFolderScanCache,
  connectFolderPath,
  hashFileStreamingSync,
  inspectFolderPath,
  listFolderAttachments,
  listFolderDevices,
  listFolderStats,
  maxAttachmentTransportBytes,
  readFolderAttachment,
  readFolderAttachmentToFile,
  readFolderModuleStates,
  scanFolderState,
  verifyFolder,
  writeDeviceHeartbeat,
  writeFolderAttachmentFromBuffer,
  writeFolderAttachmentFromFile,
  writeFolderModuleState,
  writeFolderSnapshot,
  type FolderDeviceInfo
} from './folder-files.js'
import {
  recordHash,
  resolveOperations,
  type FolderBaseline,
  type FolderOperation,
  type FolderRecord,
  type FolderSnapshot
} from './folder-model.js'

type FolderConfig = {
  user_id: string
  target_dir: string
  workspace_id: string
  device_id: string
  baseline_json: string
  auto_sync_enabled: number
  sync_attachments: number
  max_attachment_mb: number
  max_attachments_total_mb: number
  selective_json?: string
  last_sync_at: string | null
  last_status: string
  last_summary: string
}

export type FolderSelectiveConfig = {
  modules: {
    notes: boolean
    flashcards: boolean
    planning: boolean
    preferences: boolean
  }
  excludedFolderIds: string[]
}

const DEFAULT_SELECTIVE: FolderSelectiveConfig = {
  modules: {
    notes: true,
    flashcards: false,
    planning: false,
    preferences: false
  },
  excludedFolderIds: []
}

function parseSelective(raw?: string | null): FolderSelectiveConfig {
  if (!raw) return { modules: { ...DEFAULT_SELECTIVE.modules }, excludedFolderIds: [] }
  try {
    const parsed = JSON.parse(raw) as Partial<FolderSelectiveConfig>
    const m = parsed?.modules
    return {
      modules: {
        notes: typeof m?.notes === 'boolean' ? m.notes : true,
        flashcards: typeof m?.flashcards === 'boolean' ? m.flashcards : false,
        planning: typeof m?.planning === 'boolean' ? m.planning : false,
        preferences: typeof m?.preferences === 'boolean' ? m.preferences : false
      },
      excludedFolderIds: Array.isArray(parsed?.excludedFolderIds)
        ? [...new Set(parsed.excludedFolderIds.filter((id): id is string => typeof id === 'string' && id.length > 0))]
        : []
    }
  } catch {
    return { modules: { ...DEFAULT_SELECTIVE.modules }, excludedFolderIds: [] }
  }
}

function isExcludedByFolder(
  pageId: string,
  parentById: Map<string, string | null>,
  excludedSet: Set<string>
): boolean {
  if (excludedSet.size === 0) return false
  let current: string | null | undefined = pageId
  const seen = new Set<string>()
  while (current && !seen.has(current)) {
    if (excludedSet.has(current)) return true
    seen.add(current)
    current = parentById.get(current) ?? null
  }
  return false
}

const UPLOAD_REF_RE = /\/api\/uploads\/([0-9a-f-]{8,64})/gi
const ASSET_REF_RE = /\/api\/workspace\/assets\/([a-z0-9_-]{4,100})/gi
const AUTO_COMPACT_MIN_OPS = 200
const AUTO_COMPACT_MIN_ANCESTORS = 100

type CachedPageHash = {
  version: number
  updatedAt: string
  parentId: string | null
  pinned: number
  title: string
  tagsJson: string
  contentJson: string
  metaJson: string
  hash: string
}
type CachedFolderStats = {
  targetDir: string
  operationFiles: number
  snapshotCount: number
  archivedFiles: number
  attachmentsCount: number
  attachmentsBytes: number
}
type CachedPendingCount = {
  epoch: number
  fingerprint: string
  pending: number
}
const active = new Set<string>()
const passwords = new Map<string, { epoch: number; blob: Buffer }>()
const localHashCache = new Map<string, { epoch: number; entries: Map<string, CachedPageHash> }>()
const folderStatsCache = new Map<string, CachedFolderStats>()
const pendingCountCache = new Map<string, CachedPendingCount>()
const syncRevisions = new Map<string, number>()

type AutoScheduleState = {
  timer: ReturnType<typeof setInterval>
  failures: number
  nextAttemptAt: number
}
const autoSchedules = new Map<string, AutoScheduleState>()

function autoSyncIntervalMs(): number {
  const raw = Number(process.env.CATHUB_FOLDER_SYNC_INTERVAL_MS || 30_000)
  if (!Number.isFinite(raw) || raw < 500) return 30_000
  return Math.min(raw, 3_600_000)
}

function bumpSyncRevision(userId: string): number {
  const next = (syncRevisions.get(userId) ?? 0) + 1
  syncRevisions.set(userId, next)
  return next
}

function clampAttachmentMb(raw: unknown, fallback: number): number {
  const value = Number(raw)
  if (!Number.isFinite(value)) return fallback
  return Math.max(1, Math.min(50, Math.round(value)))
}

function clampAttachmentsTotalMb(raw: unknown, fallback: number): number {
  const value = Number(raw)
  if (!Number.isFinite(value)) return fallback
  return Math.max(10, Math.min(2048, Math.round(value)))
}

function clearUserCaches(userId: string) {
  passwords.delete(userId)
  localHashCache.delete(userId)
  folderStatsCache.delete(userId)
  pendingCountCache.delete(userId)
  clearFolderScanCache()
}

function emptyFolderStats(targetDir: string): CachedFolderStats {
  return {
    targetDir,
    operationFiles: 0,
    snapshotCount: 0,
    archivedFiles: 0,
    attachmentsCount: 0,
    attachmentsBytes: 0
  }
}

function refreshFolderStats(userId: string, targetDir: string): CachedFolderStats {
  try {
    const raw = listFolderStats(targetDir)
    const stats: CachedFolderStats = {
      targetDir,
      operationFiles: raw.operationFiles,
      snapshotCount: raw.snapshotCount,
      archivedFiles: raw.archivedFiles,
      attachmentsCount: raw.attachmentsCount,
      attachmentsBytes: raw.attachmentsBytes
    }
    folderStatsCache.set(userId, stats)
    return stats
  } catch {
    const cached = folderStatsCache.get(userId)
    return cached && cached.targetDir === targetDir ? cached : emptyFolderStats(targetDir)
  }
}

function getCachedFolderStats(userId: string, targetDir: string, detailed: boolean): CachedFolderStats {
  if (detailed) return refreshFolderStats(userId, targetDir)
  const cached = folderStatsCache.get(userId)
  if (cached && cached.targetDir === targetDir) return cached
  return emptyFolderStats(targetDir)
}

function computePageRecordHash(
  userId: string,
  row: ReturnType<typeof listPages>[number],
  meta: LibraryMetadata[string] | null
) {
  const epoch = offlineVault.epoch
  let bucket = localHashCache.get(userId)
  if (!bucket || bucket.epoch !== epoch) {
    bucket = { epoch, entries: new Map() }
    localHashCache.set(userId, bucket)
  }
  const metaJson = meta ? JSON.stringify(meta) : ''
  const cached = bucket.entries.get(row.id)
  if (
    cached &&
    cached.version === row.version &&
    cached.updatedAt === row.updated_at &&
    cached.parentId === (row.parent_id ?? null) &&
    cached.pinned === row.pinned &&
    cached.title === row.title &&
    cached.tagsJson === row.tags_json &&
    cached.metaJson === metaJson &&
    cached.contentJson === row.content_json
  ) {
    return cached.hash
  }
  const hash = recordHash({ kind: 'page', page: serializePageRow(row), meta })
  bucket.entries.set(row.id, {
    version: row.version,
    updatedAt: row.updated_at,
    parentId: row.parent_id ?? null,
    pinned: row.pinned,
    title: row.title,
    tagsJson: row.tags_json,
    contentJson: row.content_json,
    metaJson,
    hash
  })
  return hash
}

function localStateFingerprint(userId: string, baselineJson: string, meta: LibraryMetadata): string {
  const pageAgg = db
    .prepare(
      `SELECT COUNT(*) AS cnt, COALESCE(SUM(version), 0) AS verSum, COALESCE(MAX(updated_at), '') AS maxUpd
       FROM pages WHERE user_id = ?`
    )
    .get(userId) as { cnt: number; verSum: number; maxUpd: string }
  const tombAgg = db
    .prepare(
      `SELECT COUNT(*) AS cnt, COALESCE(MAX(deleted_at), '') AS maxDel
       FROM sync_tombstones WHERE user_id = ? AND entity_type = 'page'`
    )
    .get(userId) as { cnt: number; maxDel: string }
  const metaHash = createHash('sha256').update(JSON.stringify(meta)).digest('hex')
  const baseHash = createHash('sha256').update(baselineJson).digest('hex')
  return `${pageAgg.cnt}|${pageAgg.verSum}|${pageAgg.maxUpd}|${tombAgg.cnt}|${tombAgg.maxDel}|${metaHash}|${baseHash}`
}

function requireLocal() {
  if (!config.personalLocal)
    throw new AppError(
      'A sincronização por pasta só pode ser configurada no aplicativo deste computador.',
      403
    )
  if (offlineVault.enabled) offlineVault.assertUnlocked()
}

function readConfig(userId: string) {
  return db.prepare('SELECT * FROM folder_sync_config WHERE user_id=?').get(userId) as
    | FolderConfig
    | undefined
}

function baseline(cfg?: FolderConfig): FolderBaseline {
  return cfg ? (JSON.parse(cfg.baseline_json) as FolderBaseline) : {}
}

function countUnresolvedConflicts(userId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM note_snapshots r
       JOIN pages p ON p.id = r.page_id AND p.user_id = r.user_id
       WHERE r.user_id = ? AND r.reason = 'sync-conflict'`
    )
    .get(userId) as { count: number } | undefined
  return row?.count ?? 0
}

function extractAttachmentRefs(pages: Array<{ content_json: string }>) {
  const uploadIds = new Set<string>()
  const assetIds = new Set<string>()
  for (const page of pages) {
    UPLOAD_REF_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = UPLOAD_REF_RE.exec(page.content_json)) !== null) uploadIds.add(m[1])
    ASSET_REF_RE.lastIndex = 0
    while ((m = ASSET_REF_RE.exec(page.content_json)) !== null) assetIds.add(m[1])
  }
  return { uploadIds, assetIds }
}

function resolveSessionPassword(
  userId: string,
  epoch: number,
  input: Record<string, unknown>
): string | undefined {
  if (typeof input.password === 'string' && input.password) {
    if (!offlineVault.enabled || !offlineVault.matchesPassword(input.password))
      throw new AppError('Use a mesma senha mestra do cofre deste computador.', 409, {
        folderPasswordRequired: true
      })
    return input.password
  }
  if (passwords.get(userId)?.epoch === epoch) {
    const revealed = offlineVault.reveal(
      passwords.get(userId)!.blob,
      `folder-sync-password:${userId}`
    )
    try {
      return revealed.toString('utf8')
    } finally {
      revealed.fill(0)
    }
  }
  passwords.delete(userId)
  return undefined
}

export function stopFolderAutoSyncSchedule(userId?: string) {
  if (userId) {
    const state = autoSchedules.get(userId)
    if (state) {
      clearInterval(state.timer)
      autoSchedules.delete(userId)
    }
    return
  }
  for (const [id, state] of autoSchedules) {
    clearInterval(state.timer)
    autoSchedules.delete(id)
  }
}

export function ensureFolderAutoSyncSchedule(userId: string) {
  if (!config.personalLocal || offlineVault.locked) return
  const cfg = readConfig(userId)
  if (!cfg || !cfg.auto_sync_enabled) {
    stopFolderAutoSyncSchedule(userId)
    return
  }
  const existing = autoSchedules.get(userId)
  if (existing) {
    existing.failures = 0
    existing.nextAttemptAt = 0
    return
  }
  const interval = autoSyncIntervalMs()
  const state: AutoScheduleState = {
    failures: 0,
    nextAttemptAt: 0,
    timer: setInterval(() => {
      if (!config.personalLocal || offlineVault.locked || active.has(userId)) return
      if (Date.now() < state.nextAttemptAt) return
      let currentCfg: FolderConfig | undefined
      try {
        currentCfg = readConfig(userId)
      } catch {
        return
      }
      if (!currentCfg || !currentCfg.auto_sync_enabled) {
        stopFolderAutoSyncSchedule(userId)
        return
      }
      void syncFolder(userId, {})
        .then(() => {
          state.failures = 0
          state.nextAttemptAt = 0
        })
        .catch(() => {
          state.failures++
          const backoff = Math.min(300_000, interval * 2 ** Math.min(state.failures - 1, 4))
          state.nextAttemptAt = Date.now() + backoff
        })
    }, interval)
  }
  state.timer.unref()
  autoSchedules.set(userId, state)
}

export function inspectFolder(input: Record<string, unknown>) {
  requireLocal()
  return inspectFolderPath(input.targetDir)
}

export async function getFolderSyncStatus(
  userId: string,
  options: { detailed?: boolean } = {}
) {
  const cfg = readConfig(userId)
  const unresolvedConflicts = countUnresolvedConflicts(userId)
  const syncRevision = syncRevisions.get(userId) ?? 0
  if (!cfg) {
    localHashCache.delete(userId)
    folderStatsCache.delete(userId)
    pendingCountCache.delete(userId)
    return {
      connected: false,
      targetDir: '',
      autoSyncEnabled: false,
      backendAutoSyncActive: false,
      syncAttachments: false,
      maxAttachmentMb: 15,
      maxAttachmentsTotalMb: 250,
      attachmentsCount: 0,
      attachmentsBytesUsed: 0,
      operationFiles: 0,
      snapshotCount: 0,
      archivedFiles: 0,
      unresolvedConflicts,
      syncRevision,
      busy: active.has(userId),
      pendingChanges: 0,
      lastSyncAt: null,
      lastStatus: 'disconnected',
      lastSummary: '',
      localVaultEnabled: offlineVault.enabled,
      selective: parseSelective(null),
      devices: [] as FolderDeviceInfo[],
      deliveryState: 'idle' as 'idle' | 'written-to-folder' | 'confirmed-by-peer',
      confirmedPeers: [] as string[]
    }
  }
  if (cfg.auto_sync_enabled && !autoSchedules.has(userId) && !offlineVault.locked) {
    ensureFolderAutoSyncSchedule(userId)
  }
  const selective = parseSelective(cfg.selective_json)
  const meta = await workspaceServiceFor(userId).library()
  const epoch = offlineVault.epoch
  const fingerprint =
    localStateFingerprint(userId, cfg.baseline_json, meta) + '|' + (cfg.selective_json || '{}')
  const cachedPending = pendingCountCache.get(userId)
  let pending: number
  if (cachedPending && cachedPending.epoch === epoch && cachedPending.fingerprint === fingerprint) {
    pending = cachedPending.pending
  } else {
    const base = baseline(cfg),
      pages = listPages(userId),
      parentById = new Map(pages.map((p) => [p.id, p.parent_id ?? null])),
      excludedSet = new Set(selective.excludedFolderIds),
      seen = new Set<string>()
    pending = 0
    if (selective.modules.notes) {
      for (const row of pages) {
        if (isExcludedByFolder(row.id, parentById, excludedSet)) continue
        seen.add(row.id)
        if (computePageRecordHash(userId, row, meta[row.id] || null) !== base[row.id]?.hash)
          pending++
      }
    }
    const bucket = localHashCache.get(userId)
    if (bucket) {
      for (const id of bucket.entries.keys()) if (!seen.has(id)) bucket.entries.delete(id)
    }
    if (selective.modules.notes) {
      for (const tomb of listTombstonesSince(userId, null)) {
        if (tomb.entity_type === 'page' && !seen.has(tomb.entity_id)) {
          seen.add(tomb.entity_id)
          const hash = recordHash({
            kind: 'deleted',
            id: tomb.entity_id,
            deletedAt: tomb.deleted_at
          })
          if (hash !== base[tomb.entity_id]?.hash) pending++
        }
      }
    }
    pendingCountCache.set(userId, { epoch, fingerprint, pending })
  }
  const stats = getCachedFolderStats(userId, cfg.target_dir, !!options.detailed)
  const devices = options.detailed
    ? listFolderDevices(cfg.target_dir, cfg.workspace_id, cfg.device_id)
    : []
  const ownDevice = devices.find((d) => d.isCurrentDevice)
  const latestOwnOpId = ownDevice?.latestOwnOpId ?? null
  const lastSyncMs = cfg.last_sync_at ? Date.parse(cfg.last_sync_at) : 0
  const devicesWithDelivery = devices.map((d) => {
    const receivedLatest = d.isCurrentDevice
      ? true
      : latestOwnOpId
        ? d.knownDeviceHeads[cfg.device_id] === latestOwnOpId
        : lastSyncMs > 0 && Date.parse(d.lastSyncAt) >= lastSyncMs
    return { ...d, receivedLatest }
  })
  const confirmedPeers = devicesWithDelivery
    .filter((d) => !d.isCurrentDevice && d.receivedLatest)
    .map((d) => d.deviceName)
  const deliveryState: 'idle' | 'written-to-folder' | 'confirmed-by-peer' = !cfg.last_sync_at
    ? 'idle'
    : confirmedPeers.length > 0
      ? 'confirmed-by-peer'
      : 'written-to-folder'
  return {
    connected: true,
    targetDir: cfg.target_dir,
    autoSyncEnabled: !!cfg.auto_sync_enabled,
    backendAutoSyncActive: autoSchedules.has(userId),
    syncAttachments: !!cfg.sync_attachments,
    maxAttachmentMb: cfg.max_attachment_mb || 15,
    maxAttachmentsTotalMb: cfg.max_attachments_total_mb || 250,
    attachmentsCount: stats.attachmentsCount,
    attachmentsBytesUsed: stats.attachmentsBytes,
    operationFiles: stats.operationFiles,
    snapshotCount: stats.snapshotCount,
    archivedFiles: stats.archivedFiles,
    unresolvedConflicts,
    syncRevision,
    busy: active.has(userId),
    pendingChanges: pending,
    lastSyncAt: cfg.last_sync_at || null,
    lastStatus: cfg.last_status || 'ready',
    lastSummary: cfg.last_summary || '',
    localVaultEnabled: offlineVault.enabled,
    selective,
    devices: devicesWithDelivery,
    deliveryState,
    confirmedPeers
  }
}

export async function configureFolderSync(userId: string, input: Record<string, unknown>) {
  requireLocal()
  if (active.has(userId)) throw new AppError('Aguarde a sincronização em andamento.', 409)
  const existing = readConfig(userId)
  if ('targetDir' in input) {
    if (existing) throw new AppError('Desconecte a pasta atual antes de escolher outra.', 409)
    const { root, workspace } = connectFolderPath(input.targetDir)
    const autoEnabled =
      typeof input.autoSyncEnabled === 'boolean'
        ? input.autoSyncEnabled
        : typeof input.enabled === 'boolean'
          ? input.enabled
          : false
    const syncAttachments = input.syncAttachments === true ? 1 : 0
    const maxAttachmentMb = clampAttachmentMb(input.maxAttachmentMb, 15)
    const maxAttachmentsTotalMb = clampAttachmentsTotalMb(input.maxAttachmentsTotalMb, 250)
    db.prepare(
      `INSERT INTO folder_sync_config(
        user_id, target_dir, workspace_id, device_id,
        auto_sync_enabled, sync_attachments, max_attachment_mb, max_attachments_total_mb, selective_json
      ) VALUES(?,?,?,?,?,?,?,?,?)`
    ).run(
      userId,
      root,
      workspace.id,
      randomUUID(),
      autoEnabled ? 1 : 0,
      syncAttachments,
      maxAttachmentMb,
      maxAttachmentsTotalMb,
      JSON.stringify(parseSelective(input.selective && typeof input.selective === 'object' ? JSON.stringify(input.selective) : null))
    )
    ensureFolderAutoSyncSchedule(userId)
    pendingCountCache.delete(userId)
    refreshFolderStats(userId, root)
  } else {
    if (!existing) throw new AppError('Escolha uma pasta primeiro.', 409)
    const nextEnabled =
      typeof input.enabled === 'boolean'
        ? input.enabled
        : typeof input.autoSyncEnabled === 'boolean'
          ? input.autoSyncEnabled
          : !!existing.auto_sync_enabled
    const nextSyncAttachments =
      typeof input.syncAttachments === 'boolean'
        ? input.syncAttachments
        : !!existing.sync_attachments
    const nextMaxAttachmentMb =
      input.maxAttachmentMb !== undefined
        ? clampAttachmentMb(input.maxAttachmentMb, existing.max_attachment_mb || 15)
        : existing.max_attachment_mb || 15
    const nextMaxTotalMb =
      input.maxAttachmentsTotalMb !== undefined
        ? clampAttachmentsTotalMb(input.maxAttachmentsTotalMb, existing.max_attachments_total_mb || 250)
        : existing.max_attachments_total_mb || 250
    const nextSelective =
      input.selective && typeof input.selective === 'object'
        ? parseSelective(JSON.stringify(input.selective))
        : parseSelective(existing.selective_json)
    const hasValidField =
      typeof input.enabled === 'boolean' ||
      typeof input.autoSyncEnabled === 'boolean' ||
      typeof input.syncAttachments === 'boolean' ||
      input.maxAttachmentMb !== undefined ||
      input.maxAttachmentsTotalMb !== undefined ||
      (input.selective !== undefined && typeof input.selective === 'object')
    if (!hasValidField)
      throw new AppError('Informe uma opção válida para atualizar a sincronização.', 400)
    if (nextEnabled) verifyFolder(existing.target_dir, existing.workspace_id)
    db.prepare(
      `UPDATE folder_sync_config
       SET auto_sync_enabled=?, sync_attachments=?, max_attachment_mb=?, max_attachments_total_mb=?, selective_json=?
       WHERE user_id=?`
    ).run(
      nextEnabled ? 1 : 0,
      nextSyncAttachments ? 1 : 0,
      nextMaxAttachmentMb,
      nextMaxTotalMb,
      JSON.stringify(nextSelective),
      userId
    )
    pendingCountCache.delete(userId)
    ensureFolderAutoSyncSchedule(userId)
  }
  return getFolderSyncStatus(userId)
}

export async function disconnectFolderSync(userId: string) {
  requireLocal()
  if (active.has(userId)) throw new AppError('Aguarde a sincronização em andamento.', 409)
  stopFolderAutoSyncSchedule(userId)
  db.prepare('DELETE FROM folder_sync_config WHERE user_id=?').run(userId)
  clearUserCaches(userId)
  return getFolderSyncStatus(userId)
}

async function syncFolderAttachments(
  userId: string,
  cfg: FolderConfig,
  password: string | undefined,
  assertSession: () => void,
  pages: ReturnType<typeof listPages>
) {
  const maxFileBytes = clampAttachmentMb(cfg.max_attachment_mb, 15) * 1024 * 1024
  const maxTotalBytes = clampAttachmentsTotalMb(cfg.max_attachments_total_mb, 250) * 1024 * 1024
  const existing = await listFolderAttachments(cfg.target_dir)
  const remoteKeys = new Set(existing.entries.map((e) => `${e.kind}:${e.id}`))
  let usedBytes = existing.totalBytes
  let totalCount = existing.entries.length
  let pushed = 0
  let pulled = 0
  let skippedOversize = 0
  let skippedQuota = 0

  // 1. Export local attachments referenced by local pages (chunked v2 binary, no Base64)
  const { uploadIds, assetIds } = extractAttachmentRefs(pages)

  if (uploadIds.size > 0) {
    const uploads = listUploads(userId)
    for (const row of uploads) {
      if (!uploadIds.has(row.id) || remoteKeys.has(`upload:${row.id}`)) continue
      const filePath = join(UPLOAD_DIR, row.stored_name)
      if (!existsSync(filePath)) continue
      if (row.size > maxFileBytes) {
        skippedOversize++
        continue
      }
      const stat = statSync(filePath)
      if (stat.size > maxFileBytes) {
        skippedOversize++
        continue
      }
      const estimatedTransport = maxAttachmentTransportBytes(stat.size, 'v2', offlineVault.enabled)
      if (usedBytes + Math.min(estimatedTransport, stat.size + 64 * 1024) > maxTotalBytes) {
        skippedQuota++
        continue
      }
      assertSession()
      const { size, sha256 } = hashFileStreamingSync(filePath)
      if (size > maxFileBytes) {
        skippedOversize++
        continue
      }
      const written = await writeFolderAttachmentFromFile(
        cfg.target_dir,
        {
          workspaceId: cfg.workspace_id,
          kind: 'upload',
          id: row.id,
          name: row.original_name || 'imagem',
          mime: row.mime,
          size,
          sha256,
          createdAt: row.created_at || now()
        },
        filePath
      )
      if (written > 0) {
        usedBytes += written
        totalCount++
        remoteKeys.add(`upload:${row.id}`)
        pushed++
      }
    }
  }

  const workspaceSvc = workspaceServiceFor(userId)
  if (assetIds.size > 0) {
    const assetIndex = workspaceSvc.listAssets()
    for (const id of assetIds) {
      if (remoteKeys.has(`asset:${id}`) || !Object.hasOwn(assetIndex, id)) continue
      const meta = assetIndex[id]
      if (!meta) continue
      if (meta.size > maxFileBytes) {
        skippedOversize++
        continue
      }
      let loaded: { name: string; bytes: Buffer }
      try {
        loaded = await workspaceSvc.asset(id)
      } catch {
        continue
      }
      if (loaded.bytes.length > maxFileBytes) {
        skippedOversize++
        continue
      }
      if (usedBytes + loaded.bytes.length + 16 * 1024 > maxTotalBytes) {
        skippedQuota++
        continue
      }
      assertSession()
      const written = await writeFolderAttachmentFromBuffer(
        cfg.target_dir,
        {
          workspaceId: cfg.workspace_id,
          kind: 'asset',
          id,
          name: loaded.name,
          mime: 'application/octet-stream',
          size: loaded.bytes.length,
          sha256: createHash('sha256').update(loaded.bytes).digest('hex'),
          createdAt: now()
        },
        loaded.bytes
      )
      if (written > 0) {
        usedBytes += written
        totalCount++
        remoteKeys.add(`asset:${id}`)
        pushed++
      }
    }
  }

  // 2. Import remote attachments missing locally (supports both v2 chunked and v1 legacy)
  const localAssets = workspaceSvc.listAssets()
  for (const entry of existing.entries) {
    if (entry.kind === 'upload' ? !uploadIds.has(entry.id) : !assetIds.has(entry.id)) continue
    if (entry.kind === 'upload' && findUpload(entry.id, userId)) continue
    if (entry.kind === 'asset' && Object.hasOwn(localAssets, entry.id)) continue
    const maxEncodedBytes = maxAttachmentTransportBytes(
      maxFileBytes,
      entry.format,
      offlineVault.enabled
    )
    if (entry.sizeBytes > maxEncodedBytes) {
      skippedOversize++
      continue
    }
    assertSession()
    if (entry.kind === 'upload') {
      mkdirSync(UPLOAD_DIR, { recursive: true })
      const stagedPath = join(UPLOAD_DIR, `.sync-stage-${entry.id}-${randomUUID()}.tmp`)
      try {
        const { attachment, headBytes } = await readFolderAttachmentToFile(
          cfg.target_dir,
          cfg.workspace_id,
          entry.path,
          stagedPath,
          maxFileBytes,
          password
        )
        if (
          !Object.hasOwn(extFromMime, attachment.mime) ||
          attachment.size > maxImage ||
          !validImage(headBytes, attachment.mime)
        ) {
          unlinkSync(stagedPath)
          continue
        }
        const storedName = `${attachment.id}${extFromMime[attachment.mime]}`
        const targetPath = join(UPLOAD_DIR, storedName)
        if (!existsSync(targetPath)) {
          const { renameSync } = await import('node:fs')
          renameSync(stagedPath, targetPath)
        } else {
          unlinkSync(stagedPath)
        }
        if (!findUpload(attachment.id, userId)) {
          insertUpload({
            id: attachment.id,
            user_id: userId,
            original_name: attachment.name.slice(0, 160),
            stored_name: storedName,
            mime: attachment.mime,
            size: attachment.size,
            created_at: attachment.createdAt || now()
          })
          pulled++
        }
      } catch (error) {
        if (existsSync(stagedPath)) {
          try {
            unlinkSync(stagedPath)
          } catch {
            /* ignore */
          }
        }
        throw error
      }
    } else {
      const { attachment, bytes } = await readFolderAttachment(
        cfg.target_dir,
        cfg.workspace_id,
        entry.path,
        maxFileBytes,
        password
      )
      if (await workspaceSvc.importAsset(attachment.id, attachment.name, bytes)) {
        pulled++
      }
    }
  }

  return {
    pushed,
    pulled,
    skippedOversize,
    skippedQuota,
    attachmentsCount: totalCount,
    attachmentsBytes: usedBytes
  }
}

function runCompactionOnState(
  cfg: FolderConfig,
  state: {
    operations: FolderOperation[]
    snapshots: FolderSnapshot[]
    operationFileMap: Map<string, string>
  },
  resolved: ReturnType<typeof resolveOperations>
) {
  if (resolved.deferred > 0) {
    throw new AppError(
      'Há versões aguardando transferência. Aguarde a sincronização completar antes de compactar.',
      409
    )
  }
  const headIds = new Set<string>()
  const headOperations: FolderOperation[] = []
  for (const list of resolved.heads.values()) {
    for (const op of list) {
      headIds.add(op.id)
      headOperations.push(op)
    }
  }
  const coveredSet = new Set<string>(resolved.covered)
  const filesToArchive: string[] = []
  let newlyCovered = 0
  for (const op of state.operations) {
    if (headIds.has(op.id)) continue
    if (!coveredSet.has(op.id)) {
      coveredSet.add(op.id)
      newlyCovered++
    }
    const filePath = state.operationFileMap.get(op.id)
    if (filePath) filesToArchive.push(filePath)
  }
  if (filesToArchive.length === 0) {
    return {
      compacted: false,
      snapshotId: null as string | null,
      archivedOperations: 0,
      remainingOperations: state.operations.length
    }
  }
  const snapshot: FolderSnapshot = {
    format: 'cathub-folder-snapshot',
    version: 1,
    workspaceId: cfg.workspace_id,
    id: randomUUID(),
    deviceId: cfg.device_id,
    createdAt: now(),
    coveredIds: [...coveredSet].sort(),
    operations: headOperations
  }
  writeFolderSnapshot(cfg.target_dir, snapshot)
  const moved = archiveCompactedOperations(cfg.target_dir, snapshot.id, filesToArchive)
  writeDeviceHeartbeat(cfg.target_dir, cfg.workspace_id, cfg.device_id, {
    lastSyncAt: now(),
    latestSnapshotId: snapshot.id
  })
  return {
    compacted: true,
    snapshotId: snapshot.id,
    archivedOperations: moved,
    newlyCovered,
    remainingOperations: Math.max(0, state.operations.length - moved)
  }
}

export async function compactFolderSync(
  userId: string,
  input: Record<string, unknown> = {}
) {
  requireLocal()
  if (active.has(userId))
    throw new AppError('Uma sincronização desta pasta já está em andamento.', 409)
  const cfg = readConfig(userId)
  if (!cfg) throw new AppError('Escolha sua pasta de sincronização primeiro.', 400)
  active.add(userId)
  const epoch = offlineVault.epoch
  try {
    const password = resolveSessionPassword(userId, epoch, input)
    const state = await scanFolderState(cfg.target_dir, cfg.workspace_id, password)
    const resolved = resolveOperations(state.operations, state.snapshots)
    const result = runCompactionOnState(cfg, state, resolved)
    if (result.compacted) {
      const prev =
        folderStatsCache.get(userId)?.targetDir === cfg.target_dir
          ? folderStatsCache.get(userId)!
          : refreshFolderStats(userId, cfg.target_dir)
      folderStatsCache.set(userId, {
        ...prev,
        targetDir: cfg.target_dir,
        operationFiles: result.remainingOperations,
        snapshotCount: state.snapshots.length + 1,
        archivedFiles: prev.archivedFiles + result.archivedOperations
      })
    }
    if (password)
      passwords.set(userId, {
        epoch,
        blob: offlineVault.protect(Buffer.from(password), `folder-sync-password:${userId}`)
      })
    return {
      ok: true,
      ...result,
      status: { ...(await getFolderSyncStatus(userId)), busy: false }
    }
  } finally {
    active.delete(userId)
  }
}

export function listFolderSyncConflicts(userId: string) {
  requireLocal()
  const rows = db
    .prepare(
      `SELECT
         r.id AS revisionId,
         r.page_id AS pageId,
         r.title AS conflictTitle,
         r.plain_text AS conflictPlainText,
         r.created_at AS conflictCreatedAt,
         p.title AS currentTitle,
         p.plain_text AS currentPlainText,
         p.updated_at AS currentUpdatedAt
       FROM note_snapshots r
       JOIN pages p ON p.id = r.page_id AND p.user_id = r.user_id
       WHERE r.user_id = ? AND r.reason = 'sync-conflict'
       ORDER BY r.created_at DESC`
    )
    .all(userId) as Array<{
    revisionId: string
    pageId: string
    conflictTitle: string
    conflictPlainText: string
    conflictCreatedAt: string
    currentTitle: string
    currentPlainText: string
    currentUpdatedAt: string
  }>
  return { conflicts: rows }
}

export async function resolveFolderSyncConflict(
  userId: string,
  revisionId: string,
  input: Record<string, unknown>
) {
  requireLocal()
  const action = input.action
  if (action !== 'keep-current' && action !== 'restore-conflict' && action !== 'save-as-copy') {
    throw new AppError('Ação de resolução de conflito inválida.', 400)
  }
  const rev = db
    .prepare(
      `SELECT id, page_id, title, content_json, plain_text, reason
       FROM note_snapshots
       WHERE id = ? AND user_id = ?`
    )
    .get(revisionId, userId) as
    | {
        id: string
        page_id: string
        title: string
        content_json: string
        plain_text: string
        reason: string
      }
    | undefined
  if (!rev || rev.reason !== 'sync-conflict') {
    throw new AppError('Conflito de sincronização não encontrado ou já resolvido.', 404)
  }
  const page = getPage(rev.page_id, userId)
  if (!page) {
    throw new AppError('A nota deste conflito não existe mais.', 404)
  }
  let createdCopyId: string | null = null
  const timestamp = now()
  db.transaction(() => {
    if (action === 'restore-conflict') {
      insertPageRevision({
        id: randomUUID(),
        page_id: page.id,
        user_id: userId,
        title: page.title,
        content_json: page.content_json,
        plain_text: page.plain_text,
        reason: 'before-conflict-restore',
        created_at: timestamp
      })
      db.prepare(
        `UPDATE pages
         SET title = ?, content_json = ?, plain_text = ?, updated_at = ?, version = version + 1
         WHERE id = ? AND user_id = ?`
      ).run(rev.title, rev.content_json, rev.plain_text, timestamp, page.id, userId)
      pruneOldRevisions(page.id, userId)
    } else if (action === 'save-as-copy') {
      createdCopyId = randomUUID()
      const copyTitle = cleanTitle(`${rev.title || 'Nota'} (cópia de conflito)`)
      upsertPageExact({
        id: createdCopyId,
        user_id: userId,
        parent_id: page.parent_id,
        title: copyTitle,
        content_json: rev.content_json,
        plain_text: rev.plain_text,
        tags_json: page.tags_json,
        pinned: 0,
        created_at: timestamp,
        updated_at: timestamp
      })
    }
    db.prepare(`UPDATE note_snapshots SET reason = 'sync-conflict-resolved' WHERE id = ? AND user_id = ?`).run(
      rev.id,
      userId
    )
  })()
  bumpSyncRevision(userId)
  return {
    ok: true,
    action,
    pageId: page.id,
    createdCopyId,
    unresolvedConflicts: countUnresolvedConflicts(userId)
  }
}

export async function syncFolder(userId: string, input: Record<string, unknown> = {}) {
  requireLocal()
  if (active.has(userId))
    throw new AppError('Uma sincronização desta pasta já está em andamento.', 409)
  const cfg = readConfig(userId)
  if (!cfg) throw new AppError('Escolha sua pasta de sincronização primeiro.', 400)
  active.add(userId)
  const epoch = offlineVault.epoch
  const assertSession = () => {
    requireLocal()
    if (epoch !== offlineVault.epoch)
      throw new AppError('A sessão do cofre mudou. Desbloqueie-o e tente novamente.', 409)
  }
  try {
    const password = resolveSessionPassword(userId, epoch, input)
    const state = await scanFolderState(cfg.target_dir, cfg.workspace_id, password)
    const { operations, snapshots } = state
    assertSession()
    const initial = resolveOperations(operations, snapshots),
      base = baseline(cfg)
    // Missing files are a delayed/removed journal, never permission to delete or
    // overwrite a previously synchronized note with an older version.
    // Operations covered by a validated snapshot remain satisfied safely.
    for (const entry of Object.values(base))
      for (const head of entry.heads)
        if (!initial.ready.has(head) && !initial.covered.has(head))
          throw new AppError(
            'O histórico desta pasta ainda não está completo. Aguarde o Drive, OneDrive ou Syncthing concluir a transferência.',
            409
          )
    const selective = parseSelective(cfg.selective_json)
    const metadata = await workspaceServiceFor(userId).library()
    const localPageRows = listPages(userId)
    const parentById = new Map<string, string | null>()
    for (const [id, heads] of initial.heads) {
      const record = heads[0].record
      if (record.kind === 'page') parentById.set(id, record.page.parentId)
    }
    for (const p of localPageRows) parentById.set(p.id, p.parent_id ?? null)
    const excludedSet = new Set(selective.excludedFolderIds)
    const localPageById = new Map(localPageRows.map((p) => [p.id, p]))
    const localHashes = new Map<string, string>()
    const localDeleted = new Map<string, { kind: 'deleted'; id: string; deletedAt: string }>()
    const seenLocalIds = new Set<string>()
    if (selective.modules.notes) {
      for (const row of localPageRows) {
        if (isExcludedByFolder(row.id, parentById, excludedSet)) continue
        seenLocalIds.add(row.id)
        localPageById.set(row.id, row)
        localHashes.set(row.id, computePageRecordHash(userId, row, metadata[row.id] || null))
      }
    }
    const hashBucket = localHashCache.get(userId)
    if (hashBucket) {
      for (const id of hashBucket.entries.keys()) {
        if (!seenLocalIds.has(id)) hashBucket.entries.delete(id)
      }
    }
    for (const tomb of listTombstonesSince(userId, null)) {
      if (selective.modules.notes && tomb.entity_type === 'page' && !localPageById.has(tomb.entity_id) && !isExcludedByFolder(tomb.entity_id, parentById, excludedSet)) {
        const deletedRec = {
          kind: 'deleted' as const,
          id: tomb.entity_id,
          deletedAt: tomb.deleted_at
        }
        localDeleted.set(tomb.entity_id, deletedRec)
        localHashes.set(tomb.entity_id, recordHash(deletedRec))
      }
    }
    const buildLocalRecord = (id: string): FolderRecord | undefined => {
      const row = localPageById.get(id)
      if (row) return { kind: 'page', page: serializePageRow(row), meta: metadata[id] || null }
      return localDeleted.get(id)
    }

    let pushed = 0
    for (const [id, hash] of localHashes) {
      const remote = initial.heads.get(id)?.[0]
      if (hash === base[id]?.hash || hash === remote?.hash) continue
      const record = buildLocalRecord(id)
      if (!record) continue
      const operation: FolderOperation = {
        format: 'cathub-folder-operation',
        version: 1,
        workspaceId: cfg.workspace_id,
        id: randomUUID(),
        deviceId: cfg.device_id,
        noteId: id,
        parents: base[id]?.heads || [],
        at: now(),
        record,
        hash
      }
      assertSession()
      appendFolderOperation(cfg.target_dir, operation)
      operations.push(operation)
      pushed++
    }
    const resolved = resolveOperations(operations, snapshots),
      nextBase: FolderBaseline = {},
      incoming = new Map<string, FolderRecord>(),
      losing: FolderOperation[] = []
    let conflicts = 0
    // Apply the selection to remote ancestry too; unselected records must never
    // be interpreted as missing local notes or re-imported after being excluded.
    const remoteParents = new Map(parentById)
    for (const [id, heads] of resolved.heads) {
      const record = heads[0].record
      if (record.kind === 'page') remoteParents.set(id, record.page.parentId)
    }
    for (const [id, heads] of resolved.heads) {
      if (!selective.modules.notes || isExcludedByFolder(id, remoteParents, excludedSet)) {
        if (base[id]) nextBase[id] = base[id]
        continue
      }
      const winner = heads[0],
        ownHash = localHashes.get(id) ?? ''
      nextBase[id] = { hash: winner.hash, heads: heads.map((h) => h.id).sort() }
      if (winner.hash !== ownHash) incoming.set(id, winner.record)
      if (heads.length > 1 && heads.some((h) => !base[id]?.heads.includes(h.id))) {
        conflicts++
        for (const op of heads.slice(1))
          if (op.record.kind === 'page' && op.hash !== winner.hash && op.hash !== ownHash)
            losing.push(op)
      }
    }
    const availableParents = new Set(
      [...localPageById.keys()].filter((id) => incoming.get(id)?.kind !== 'deleted')
    )
    const waiting = new Map([...incoming].filter(([, r]) => r.kind === 'page'))
    let progressed = true
    while (progressed) {
      progressed = false
      for (const [id, r] of waiting) {
        if (r.kind === 'page' && (!r.page.parentId || availableParents.has(r.page.parentId))) {
          availableParents.add(id)
          waiting.delete(id)
          progressed = true
        }
      }
    }
    for (const [id] of waiting) {
      incoming.delete(id)
      if (base[id]) nextBase[id] = base[id]
      else delete nextBase[id]
      resolved.deferred++
    }
    const pages = [],
      tombstones = [],
      meta: LibraryMetadata = {}
    for (const [id, record] of incoming) {
      if (record.kind === 'page') {
        pages.push(record.page)
        if (record.meta) meta[id] = record.meta
      } else
        tombstones.push({ entityType: 'page' as const, entityId: id, deletedAt: record.deletedAt })
    }
    if (pages.length > 0 || tombstones.length > 0) {
      const latestMeta = await workspaceServiceFor(userId).library()
      assertSession()
      await applyIncomingStandardDelta(userId, {
        pages,
        tombstones,
        uploads: [],
        libraryMeta: meta,
        preferIncoming: true,
        assertUnchanged: () => {
          assertSession()
          for (const [id] of incoming) {
            const current = getPage(id, userId),
              currentHash = current
                ? computePageRecordHash(userId, current, latestMeta[id] || null)
                : localDeleted.has(id)
                  ? (localHashes.get(id) ?? '')
                  : ''
            if (currentHash !== (localHashes.get(id) ?? ''))
              throw new AppError(
                'Uma nota mudou durante a sincronização. Sua edição foi preservada; tente novamente.',
                409
              )
          }
        }
      })
    }

    const persistConflicts = () => {
      if (losing.length === 0) return
      const timestamp = now()
      for (const operation of losing) {
        const record = operation.record
        if (record.kind !== 'page' || !getPage(operation.noteId, userId)) continue
        const doc = normalizeDoc(record.page.content)
        insertPageRevision({
          id: randomUUID(),
          page_id: operation.noteId,
          user_id: userId,
          title: cleanTitle(record.page.title),
          content_json: JSON.stringify(doc),
          plain_text: plainText(doc),
          reason: 'sync-conflict',
          created_at: timestamp
        })
        pruneOldRevisions(operation.noteId, userId)
      }
    }

    // Group all conflict-preservation writes in a single DB/vault transaction.
    // When attachments are enabled, persist conflicts before attachment I/O so
    // nothing is lost if attachments fail; otherwise combine with config commit below.
    let conflictsPersisted = false
    if (losing.length > 0 && cfg.sync_attachments) {
      db.transaction(persistConflicts)()
      conflictsPersisted = true
    }

    let attachments = {
      pushed: 0,
      pulled: 0,
      skippedOversize: 0,
      skippedQuota: 0,
      attachmentsCount: 0,
      attachmentsBytes: 0
    }
    if (cfg.sync_attachments && selective.modules.notes) {
      const pagesForAttachments = (incoming.size > 0 ? listPages(userId) : localPageRows)
        .filter((p) => !isExcludedByFolder(p.id, remoteParents, excludedSet))
      attachments = await syncFolderAttachments(
        userId,
        cfg,
        password,
        assertSession,
        pagesForAttachments
      )
    }

    const modulesResult =
      selective.modules.flashcards || selective.modules.planning || selective.modules.preferences
        ? await syncFolderModules(userId, cfg, selective, password, assertSession)
        : { flashcards: 0, planning: 0, preferences: 0 }

    // Coordinated auto-compaction when superseded history grows large
    let compactedCount = 0
    let snapshotsDelta = 0
    if (resolved.deferred === 0 && operations.length >= AUTO_COMPACT_MIN_OPS) {
      const headCount = [...resolved.heads.values()].reduce((sum, list) => sum + list.length, 0)
      if (operations.length - headCount >= AUTO_COMPACT_MIN_ANCESTORS) {
        const compacted = runCompactionOnState(cfg, state, resolved)
        compactedCount = compacted.archivedOperations
        if (compacted.compacted) snapshotsDelta = 1
      }
    }

    const nextStatus = resolved.deferred ? 'waiting' : 'ok'
    const nextBaselineJson = JSON.stringify(nextBase)
    const attachmentPart =
      cfg.sync_attachments &&
      (attachments.pushed > 0 ||
        attachments.pulled > 0 ||
        attachments.skippedOversize > 0 ||
        attachments.skippedQuota > 0)
        ? ` · Anexos: ${attachments.pushed} enviado(s), ${attachments.pulled} recebido(s)${attachments.skippedOversize ? `, ${attachments.skippedOversize} acima do limite de tamanho` : ''}${attachments.skippedQuota ? `, ${attachments.skippedQuota} acima do limite de espaço` : ''}`
        : ''
    const modulesTotal =
      modulesResult.flashcards + modulesResult.planning + modulesResult.preferences
    const modulesPart =
      modulesTotal > 0
        ? ` · Módulos: ${[
            modulesResult.flashcards ? `${modulesResult.flashcards} flashcard(s)` : '',
            modulesResult.planning ? `${modulesResult.planning} item(ns) de planejamento` : '',
            modulesResult.preferences ? 'preferências' : ''
          ]
            .filter(Boolean)
            .join(', ')}`
        : ''
    const compactPart = compactedCount > 0 ? ` · ${compactedCount} versão(ões) antiga(s) compactada(s)` : ''
    const summary = `${pushed} enviada(s), ${incoming.size} recebida(s)${conflicts ? `, ${conflicts} conflito(s) com versões preservadas` : ''}${attachmentPart}${modulesPart}${compactPart}${resolved.deferred ? `. ${resolved.deferred} versão(ões) aguardando arquivos do Drive, OneDrive ou Syncthing` : ''}.`

    // Compute clock-independent acked heads per device for Device Hub delivery confirmation
    const knownDeviceHeads: Record<string, string> = {}
    const latestAtByDevice = new Map<string, number>()
    for (const op of resolved.ready.values()) {
      const opMs = Date.parse(op.at) || 0
      const prevMs = latestAtByDevice.get(op.deviceId) ?? -1
      if (opMs >= prevMs) {
        latestAtByDevice.set(op.deviceId, opMs)
        knownDeviceHeads[op.deviceId] = op.id
      }
    }
    const latestOwnOpId = knownDeviceHeads[cfg.device_id] ?? null

    // Avoid rewriting SQLite (and re-encrypting the full offline vault to disk)
    // on idle background polls when nothing changed.
    const unchanged =
      pushed === 0 &&
      incoming.size === 0 &&
      conflicts === 0 &&
      attachments.pushed === 0 &&
      attachments.pulled === 0 &&
      modulesTotal === 0 &&
      compactedCount === 0 &&
      resolved.deferred === 0 &&
      cfg.last_status === nextStatus &&
      cfg.last_sync_at !== null &&
      cfg.baseline_json === nextBaselineJson
    if (!unchanged || (!conflictsPersisted && losing.length > 0)) {
      const ts = now()
      // Commit conflict revisions (if not already persisted) and baseline confirmation atomically
      // only after all sync work has been persisted.
      db.transaction(() => {
        if (!conflictsPersisted && losing.length > 0) {
          persistConflicts()
          conflictsPersisted = true
        }
        if (!unchanged) {
          db.prepare(
            'UPDATE folder_sync_config SET baseline_json=?,last_sync_at=?,last_status=?,last_summary=? WHERE user_id=?'
          ).run(nextBaselineJson, ts, nextStatus, summary, userId)
        }
      })()
      if (!unchanged) {
        writeDeviceHeartbeat(cfg.target_dir, cfg.workspace_id, cfg.device_id, {
          lastSyncAt: ts,
          latestSnapshotId: snapshots.length ? snapshots[snapshots.length - 1].id : null,
          pendingChanges: 0,
          unresolvedConflicts: countUnresolvedConflicts(userId),
          latestOwnOpId,
          knownDeviceHeads
        })
        if (
          incoming.size > 0 ||
          pushed > 0 ||
          conflicts > 0 ||
          attachments.pulled > 0 ||
          modulesTotal > 0
        ) {
          bumpSyncRevision(userId)
        }
      }
      pendingCountCache.delete(userId)
    }

    const prevStats =
      folderStatsCache.get(userId)?.targetDir === cfg.target_dir
        ? folderStatsCache.get(userId)!
        : emptyFolderStats(cfg.target_dir)
    folderStatsCache.set(userId, {
      targetDir: cfg.target_dir,
      operationFiles: Math.max(0, operations.length - compactedCount),
      snapshotCount: snapshots.length + snapshotsDelta,
      archivedFiles: prevStats.archivedFiles + compactedCount,
      attachmentsCount: cfg.sync_attachments
        ? attachments.attachmentsCount
        : prevStats.attachmentsCount,
      attachmentsBytes: cfg.sync_attachments
        ? attachments.attachmentsBytes
        : prevStats.attachmentsBytes
    })
    if (password)
      passwords.set(userId, {
        epoch,
        blob: offlineVault.protect(Buffer.from(password), `folder-sync-password:${userId}`)
      })
    const sched = autoSchedules.get(userId)
    if (sched) {
      sched.failures = 0
      sched.nextAttemptAt = 0
    }
    return {
      ok: true,
      summary,
      pushed,
      pulled: incoming.size,
      conflicts,
      deferred: resolved.deferred,
      attachments,
      modules: modulesResult,
      compactedOperations: compactedCount,
      status: { ...(await getFolderSyncStatus(userId)), busy: false }
    }
  } catch (error) {
    if (!offlineVault.locked)
      db.prepare('UPDATE folder_sync_config SET last_status=?,last_summary=? WHERE user_id=?').run(
        error instanceof AppError && error.details?.folderPasswordRequired
          ? 'password-required'
          : 'error',
        error instanceof AppError
          ? error.message
          : 'A pasta está indisponível. Confira o Drive, OneDrive ou Syncthing e tente novamente.',
        userId
      )
    if (error instanceof AppError) throw error
    throw new AppError(
      'Não foi possível acessar a pasta. Verifique o Drive, OneDrive ou Syncthing; suas notas continuam neste computador.',
      409
    )
  } finally {
    active.delete(userId)
  }
}
