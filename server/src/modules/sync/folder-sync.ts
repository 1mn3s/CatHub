import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { config } from '../../config.js'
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
import { workspaceServiceFor } from '../local-workspace/routes.js'
import type { LibraryMetadata } from '../local-workspace/model.js'
import { applyIncomingStandardDelta, serializePageRow } from './service.js'
import { listTombstonesSince } from './repository.js'
import {
  appendFolderOperation,
  clearFolderScanCache,
  connectFolderPath,
  scanFolder,
  verifyFolder
} from './folder-files.js'
import {
  recordHash,
  resolveOperations,
  type FolderBaseline,
  type FolderOperation,
  type FolderRecord
} from './folder-model.js'

type FolderConfig = {
  user_id: string
  target_dir: string
  workspace_id: string
  device_id: string
  baseline_json: string
  auto_sync_enabled: number
  last_sync_at: string | null
  last_status: string
  last_summary: string
}
const active = new Set<string>()
const passwords = new Map<string, { epoch: number; blob: Buffer }>()
const localHashCache = new Map<string, { epoch: number; entries: Map<string, { sig: string; hash: string }> }>()
function clearUserCaches(userId: string) {
  passwords.delete(userId)
  localHashCache.delete(userId)
  clearFolderScanCache()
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
  const sig = `${row.version}|${row.updated_at}|${row.parent_id ?? ''}|${row.pinned}|${row.title.length}|${row.content_json.length}|${row.tags_json}|${meta ? JSON.stringify(meta) : ''}`
  const cached = bucket.entries.get(row.id)
  if (cached && cached.sig === sig) return cached.hash
  const hash = recordHash({ kind: 'page', page: serializePageRow(row), meta })
  bucket.entries.set(row.id, { sig, hash })
  return hash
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
    FolderConfig | undefined
}
function baseline(cfg?: FolderConfig): FolderBaseline {
  return cfg ? (JSON.parse(cfg.baseline_json) as FolderBaseline) : {}
}
async function localRecords(userId: string, metadata?: LibraryMetadata) {
  const meta = metadata || (await workspaceServiceFor(userId).library()),
    records = new Map<string, FolderRecord>()
  for (const row of listPages(userId))
    records.set(row.id, { kind: 'page', page: serializePageRow(row), meta: meta[row.id] || null })
  for (const tomb of listTombstonesSince(userId, null))
    if (tomb.entity_type === 'page' && !records.has(tomb.entity_id))
      records.set(tomb.entity_id, {
        kind: 'deleted',
        id: tomb.entity_id,
        deletedAt: tomb.deleted_at
      })
  return records
}
export async function getFolderSyncStatus(userId: string) {
  const cfg = readConfig(userId)
  if (!cfg) {
    localHashCache.delete(userId)
    return {
      connected: false,
      targetDir: '',
      autoSyncEnabled: false,
      busy: active.has(userId),
      pendingChanges: 0,
      lastSyncAt: null,
      lastStatus: 'disconnected',
      lastSummary: '',
      localVaultEnabled: offlineVault.enabled
    }
  }
  const base = baseline(cfg),
    meta = await workspaceServiceFor(userId).library(),
    pages = listPages(userId),
    seen = new Set<string>()
  let pending = 0
  for (const row of pages) {
    seen.add(row.id)
    if (computePageRecordHash(userId, row, meta[row.id] || null) !== base[row.id]?.hash) pending++
  }
  const bucket = localHashCache.get(userId)
  if (bucket) {
    for (const id of bucket.entries.keys()) if (!seen.has(id)) bucket.entries.delete(id)
  }
  for (const tomb of listTombstonesSince(userId, null)) {
    if (tomb.entity_type === 'page' && !seen.has(tomb.entity_id)) {
      seen.add(tomb.entity_id)
      const hash = recordHash({ kind: 'deleted', id: tomb.entity_id, deletedAt: tomb.deleted_at })
      if (hash !== base[tomb.entity_id]?.hash) pending++
    }
  }
  return {
    connected: true,
    targetDir: cfg.target_dir,
    autoSyncEnabled: !!cfg.auto_sync_enabled,
    busy: active.has(userId),
    pendingChanges: pending,
    lastSyncAt: cfg.last_sync_at || null,
    lastStatus: cfg.last_status || 'ready',
    lastSummary: cfg.last_summary || '',
    localVaultEnabled: offlineVault.enabled
  }
}
export async function configureFolderSync(userId: string, input: Record<string, unknown>) {
  requireLocal()
  if (active.has(userId)) throw new AppError('Aguarde a sincronização em andamento.', 409)
  const existing = readConfig(userId)
  if ('targetDir' in input) {
    if (existing) throw new AppError('Desconecte a pasta atual antes de escolher outra.', 409)
    const { root, workspace } = connectFolderPath(input.targetDir)
    db.prepare(
      'INSERT INTO folder_sync_config(user_id,target_dir,workspace_id,device_id) VALUES(?,?,?,?)'
    ).run(userId, root, workspace.id, randomUUID())
  } else {
    if (!existing) throw new AppError('Escolha uma pasta primeiro.', 409)
    if (typeof input.enabled !== 'boolean')
      throw new AppError('Informe se a sincronização automática deve ficar ativa.', 400)
    if (input.enabled) verifyFolder(existing.target_dir, existing.workspace_id)
    db.prepare('UPDATE folder_sync_config SET auto_sync_enabled=? WHERE user_id=?').run(
      input.enabled ? 1 : 0,
      userId
    )
  }
  return getFolderSyncStatus(userId)
}
export async function disconnectFolderSync(userId: string) {
  requireLocal()
  if (active.has(userId)) throw new AppError('Aguarde a sincronização em andamento.', 409)
  db.prepare('DELETE FROM folder_sync_config WHERE user_id=?').run(userId)
  clearUserCaches(userId)
  return getFolderSyncStatus(userId)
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
    let password: string | undefined
    if (typeof input.password === 'string' && input.password) {
      if (!offlineVault.enabled || !offlineVault.matchesPassword(input.password))
        throw new AppError('Use a mesma senha mestra do cofre deste computador.', 409, {
          folderPasswordRequired: true
        })
      password = input.password
    } else if (passwords.get(userId)?.epoch === epoch) {
      const revealed = offlineVault.reveal(
        passwords.get(userId)!.blob,
        `folder-sync-password:${userId}`
      )
      try {
        password = revealed.toString('utf8')
      } finally {
        revealed.fill(0)
      }
    } else passwords.delete(userId)
    const operations = await scanFolder(cfg.target_dir, cfg.workspace_id, password)
    assertSession()
    const initial = resolveOperations(operations),
      base = baseline(cfg)
    // Missing files are a delayed/removed journal, never permission to delete or
    // overwrite a previously synchronized note with an older version.
    for (const entry of Object.values(base))
      for (const head of entry.heads)
        if (!initial.ready.has(head))
          throw new AppError(
            'O histórico desta pasta ainda não está completo. Aguarde o Drive, OneDrive ou Syncthing concluir a transferência.',
            409
          )
    const metadata = await workspaceServiceFor(userId).library(),
      local = await localRecords(userId, metadata)
    let pushed = 0
    for (const [id, record] of local) {
      const hash = recordHash(record),
        remote = initial.heads.get(id)?.[0]
      if (hash === base[id]?.hash || hash === remote?.hash) continue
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
    const resolved = resolveOperations(operations),
      nextBase: FolderBaseline = {},
      incoming = new Map<string, FolderRecord>(),
      losing: FolderOperation[] = []
    let conflicts = 0
    for (const [id, heads] of resolved.heads) {
      const winner = heads[0],
        own = local.get(id)
      nextBase[id] = { hash: winner.hash, heads: heads.map((h) => h.id).sort() }
      if (winner.hash !== recordHash(own)) incoming.set(id, winner.record)
      if (heads.length > 1 && heads.some((h) => !base[id]?.heads.includes(h.id))) {
        conflicts++
        for (const op of heads.slice(1))
          if (op.record.kind === 'page' && op.hash !== winner.hash && op.hash !== recordHash(own))
            losing.push(op)
      }
    }
    const availableParents = new Set(
      [...local]
        .filter(([id, r]) => r.kind === 'page' && incoming.get(id)?.kind !== 'deleted')
        .map(([id]) => id)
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
              currentRecord: FolderRecord | undefined = current
                ? { kind: 'page', page: serializePageRow(current), meta: latestMeta[id] || null }
                : local.get(id)?.kind === 'deleted'
                  ? local.get(id)
                  : undefined
            if (recordHash(currentRecord) !== recordHash(local.get(id)))
              throw new AppError(
                'Uma nota mudou durante a sincronização. Sua edição foi preservada; tente novamente.',
                409
              )
          }
        }
      })
    }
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
        created_at: now()
      })
      pruneOldRevisions(operation.noteId, userId)
    }
    const nextStatus = resolved.deferred ? 'waiting' : 'ok'
    const nextBaselineJson = JSON.stringify(nextBase)
    const summary = `${pushed} enviada(s), ${incoming.size} recebida(s)${conflicts ? `, ${conflicts} conflito(s) com versões preservadas` : ''}${resolved.deferred ? `. ${resolved.deferred} versão(ões) aguardando arquivos do Drive, OneDrive ou Syncthing` : ''}.`
    // Avoid rewriting SQLite (and re-encrypting the full offline vault to disk)
    // on idle background polls when nothing changed.
    const unchanged =
      pushed === 0 &&
      incoming.size === 0 &&
      conflicts === 0 &&
      resolved.deferred === 0 &&
      cfg.last_status === nextStatus &&
      cfg.last_sync_at !== null &&
      cfg.baseline_json === nextBaselineJson
    if (!unchanged) {
      db.prepare(
        'UPDATE folder_sync_config SET baseline_json=?,last_sync_at=?,last_status=?,last_summary=? WHERE user_id=?'
      ).run(nextBaselineJson, now(), nextStatus, summary, userId)
    }
    if (password)
      passwords.set(userId, {
        epoch,
        blob: offlineVault.protect(Buffer.from(password), `folder-sync-password:${userId}`)
      })
    return {
      ok: true,
      summary,
      pushed,
      pulled: incoming.size,
      conflicts,
      deferred: resolved.deferred,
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
