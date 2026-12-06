import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { config } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { db } from '../../persistence/connection.js'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { cleanTitle, normalizeDoc, plainText } from '../../content.js'
import { getPage, insertPageRevision, listPages, now, pruneOldRevisions } from '../library/repository.js'
import { workspaceServiceFor } from '../local-workspace/routes.js'
import type { LibraryMetadata } from '../local-workspace/model.js'
import { applyIncomingStandardDelta, serializePageRow } from './service.js'
import { listTombstonesSince } from './repository.js'
import { cloudRecordHash, chooseCloudRecord, type CloudRecord } from './cloud-merge.js'
import { decryptCloudItem, encryptCloudItem } from './cloud-crypto.js'
import { SupabaseTransport, validateCloudProject, validatePublishableKey, type CloudFetch, type CloudRemoteItem } from './supabase-transport.js'

type CloudConfig = {
  user_id: string; project_url: string; publishable_key: string; owner_id: string; email: string
  secret_blob: string; baseline_json: string; last_sync_at: string | null; last_status: string; last_summary: string
}
type CloudSecrets = { refreshToken: string; cloudKey: string; keyringDigest: string }
const active = new Set<string>()
const ID = /^[a-zA-Z0-9_-]{4,80}$/

function requireLocalVault() {
  if (!config.personalLocal) throw new AppError('A nuvem pessoal é configurada no aplicativo local deste computador.', 403)
  if (!offlineVault.enabled) throw new AppError('Ative o cofre offline em Segurança antes de conectar sua nuvem pessoal.', 409)
  offlineVault.assertUnlocked()
}
function readConfig(userId: string) {
  return db.prepare('SELECT * FROM cloud_sync_config WHERE user_id=?').get(userId) as CloudConfig | undefined
}
function protectSecrets(userId: string, value: CloudSecrets) {
  const bytes = Buffer.from(JSON.stringify(value))
  try { return offlineVault.protect(bytes, `cloud-sync:${userId}`).toString('base64') }
  finally { bytes.fill(0) }
}
function readSecrets(cfg: CloudConfig): CloudSecrets {
  const bytes = offlineVault.reveal(Buffer.from(cfg.secret_blob, 'base64'), `cloud-sync:${cfg.user_id}`)
  try { return JSON.parse(bytes.toString()) as CloudSecrets }
  finally { bytes.fill(0) }
}
function saveSecrets(cfg: CloudConfig, value: CloudSecrets) {
  db.prepare('UPDATE cloud_sync_config SET secret_blob=? WHERE user_id=?').run(protectSecrets(cfg.user_id, value), cfg.user_id)
}
function keyringDigest(value: unknown): string {
  const sort = (item: unknown): unknown => Array.isArray(item) ? item.map(sort)
    : item && typeof item === 'object' ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sort(v)])) : item
  return createHash('sha256').update(JSON.stringify(sort(value))).digest('hex')
}
function baseline(cfg?: CloudConfig): Record<string, string> { return cfg ? JSON.parse(cfg.baseline_json) : {} }

function localRecords(userId: string, metadata: LibraryMetadata): Map<string, CloudRecord> {
  const records = new Map<string, CloudRecord>()
  for (const row of listPages(userId)) records.set(row.id, { kind: 'page', page: serializePageRow(row), meta: metadata[row.id] || null })
  for (const tomb of listTombstonesSince(userId, null)) if (tomb.entity_type === 'page' && !records.has(tomb.entity_id))
    records.set(tomb.entity_id, { kind: 'deleted', id: tomb.entity_id, deletedAt: tomb.deleted_at })
  return records
}

export async function getPersonalCloudStatus(userId: string) {
  const cfg = readConfig(userId)
  const records = localRecords(userId, await workspaceServiceFor(userId).library())
  const base = baseline(cfg)
  let pending = 0
  for (const [id, record] of records) if (cloudRecordHash(record) !== base[id]) pending++
  return {
    connected: !!cfg, projectUrl: cfg?.project_url || '', email: cfg?.email || '',
    localVaultEnabled: offlineVault.enabled, busy: active.has(userId), pendingChanges: pending,
    lastSyncAt: cfg?.last_sync_at || null, lastStatus: cfg?.last_status || 'disconnected', lastSummary: cfg?.last_summary || '',
    scope: 'notes-and-links', galleryIncluded: false
  }
}

async function exclusive<T>(userId: string, action: () => Promise<T>) {
  if (active.has(userId)) throw new AppError('Uma operação com a nuvem já está em andamento neste dispositivo.', 409)
  active.add(userId)
  try { return await action() } finally { active.delete(userId) }
}

export async function connectPersonalCloud(userId: string, input: Record<string, unknown>, fetchFn: CloudFetch = fetch) {
  requireLocalVault()
  return exclusive(userId, async () => {
    const url = validateCloudProject(input.projectUrl), publicKey = validatePublishableKey(input.publishableKey)
    const email = typeof input.email === 'string' ? input.email.trim() : ''
    const password = typeof input.accountPassword === 'string' ? input.accountPassword : ''
    const master = typeof input.masterPassword === 'string' ? input.masterPassword : ''
    if (!email || email.length > 320 || !password || password.length > 1024) throw new AppError('Informe o e-mail e a senha da sua conta de sincronização.', 400)
    if (!offlineVault.matchesPassword(master)) throw new AppError('Informe exatamente a senha mestra deste cofre, incluindo espaços.', 409)
    if (password === master) throw new AppError('Use uma senha de acesso à nuvem diferente da senha mestra. A senha mestra deve permanecer somente nos seus dispositivos.', 400)
    const existing = readConfig(userId)
    if (existing && existing.project_url !== url) throw new AppError('Desconecte a nuvem atual antes de escolher outro projeto.', 409)
    const transport = new SupabaseTransport(url, publicKey, fetchFn)
    const session = await transport.signIn(email, password)
    if (existing && existing.owner_id !== session.user.id) throw new AppError('Este dispositivo já está vinculado a outra conta. Desconecte-a primeiro.', 409)
    let head = await transport.open(session.access_token)
    if (!head.keyring) {
      const newKey = randomBytes(32)
      try {
        head = await transport.initialize(session.access_token, offlineVault.exportValue({
          kind: 'cathub-cloud-key-v1', ownerId: session.user.id, key: newKey.toString('base64')
        }))
      } finally { newKey.fill(0) }
    }
    let keyRecord: { kind: string; ownerId: string; key: string }
    try { keyRecord = offlineVault.importValue(head.keyring, master, false, true) as typeof keyRecord }
    catch { throw new AppError('Esta nuvem foi protegida com outra senha mestra. Use o mesmo cofre e a mesma senha dos seus outros dispositivos.', 409) }
    if (keyRecord?.kind !== 'cathub-cloud-key-v1' || keyRecord.ownerId !== session.user.id ||
      typeof keyRecord.key !== 'string' || Buffer.from(keyRecord.key, 'base64').length !== 32)
      throw new AppError('A chave desta nuvem pessoal é inválida.', 409)
    const secret = protectSecrets(userId, { refreshToken: session.refresh_token, cloudKey: keyRecord.key, keyringDigest: keyringDigest(head.keyring) })
    db.prepare(`INSERT INTO cloud_sync_config(user_id,project_url,publishable_key,owner_id,email,secret_blob)
      VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET publishable_key=excluded.publishable_key,
      email=excluded.email,secret_blob=excluded.secret_blob,last_status='ready',last_summary=''`)
      .run(userId, url, publicKey, session.user.id, session.user.email || email, secret)
    return { ...await getPersonalCloudStatus(userId), busy: false }
  })
}

export async function disconnectPersonalCloud(userId: string) {
  requireLocalVault()
  return exclusive(userId, async () => {
    db.prepare('DELETE FROM cloud_sync_config WHERE user_id=?').run(userId)
    return { ...await getPersonalCloudStatus(userId), busy: false }
  })
}

function validateRecord(value: unknown, id: string): CloudRecord {
  const item = value as CloudRecord
  if (item?.kind === 'deleted' && item.id === id && typeof item.deletedAt === 'string' && Number.isFinite(Date.parse(item.deletedAt))) return item
  if (item?.kind !== 'page' || !item.page || item.page.id !== id || typeof item.page.title !== 'string' ||
    !Array.isArray(item.page.tags) || typeof item.page.updatedAt !== 'string' || !Number.isFinite(Date.parse(item.page.updatedAt)) ||
    typeof item.page.createdAt !== 'string' || !Number.isFinite(Date.parse(item.page.createdAt)) ||
    (item.page.parentId !== null && (typeof item.page.parentId !== 'string' || !ID.test(item.page.parentId))))
    throw new AppError('Uma nota criptografada da nuvem possui formato inválido. Nenhuma nota foi importada.', 409)
  normalizeDoc(item.page.content)
  return { ...item, meta: item.meta || null }
}

export async function syncPersonalCloud(userId: string, fetchFn: CloudFetch = fetch) {
  requireLocalVault()
  return exclusive(userId, async () => {
    const cfg = readConfig(userId)
    if (!cfg) throw new AppError('Conecte sua conta em Minha nuvem primeiro.', 400)
    const secrets = readSecrets(cfg), key = Buffer.from(secrets.cloudKey, 'base64')
    const epoch = offlineVault.epoch
    const assertSession = () => {
      offlineVault.assertUnlocked()
      if (offlineVault.epoch !== epoch) throw new AppError('A sessão do cofre mudou. Sincronize novamente após desbloqueá-lo.', 409)
    }
    try {
      const transport = new SupabaseTransport(cfg.project_url, cfg.publishable_key, fetchFn)
      const session = await transport.refresh(secrets.refreshToken)
      assertSession()
      if (session.user.id !== cfg.owner_id) throw new AppError('A conta da nuvem não corresponde a este cofre.', 403)
      // Refresh tokens may rotate. Persist immediately, including when a later sync step fails.
      saveSecrets(cfg, { ...secrets, refreshToken: session.refresh_token })
      const head = await transport.open(session.access_token)
      if (!Number.isSafeInteger(head.revision) || head.revision < 0 || !head.keyring) throw new AppError('A nuvem não está inicializada.', 409)
      if (keyringDigest(head.keyring) !== secrets.keyringDigest) throw new AppError('A chave da nuvem foi alterada. Reconecte a conta com a senha mestra para verificar o cofre antes de sincronizar.', 409)
      const metadata = await workspaceServiceFor(userId).library()
      const local = localRecords(userId, metadata), remote = new Map<string, CloudRecord>()
      let after = '', more = true
      while (more) {
        const page = await transport.pull(session.access_token, head.revision, after)
        if (!Array.isArray(page.items) || (page.more && !page.items.length)) throw new AppError('A nuvem retornou uma página incompleta. Tente novamente.', 409)
        for (const row of page.items) {
          if (!ID.test(row.id) || row.id <= after || remote.has(row.id)) throw new AppError('A nuvem retornou registros inconsistentes.', 409)
          remote.set(row.id, validateRecord(decryptCloudItem(row.ciphertext, key, cfg.owner_id, row.id), row.id))
          after = row.id
        }
        more = page.more === true
      }
      const base = baseline(cfg), nextBase: Record<string, string> = {}, outgoing: CloudRemoteItem[] = []
      const incoming = new Map<string, CloudRecord>(), losingRemote: Array<{ id: string; record: CloudRecord }> = []
      let conflicts = 0
      for (const id of new Set([...local.keys(), ...remote.keys()])) {
        const own = local.get(id), other = remote.get(id)
        const choice = chooseCloudRecord(own, other, base[id] || '')
        if (choice.conflict) conflicts++
        const chosen = choice.source === 'remote' ? other : own || other
        if (!chosen) continue
        nextBase[id] = cloudRecordHash(chosen)
        if (choice.source === 'local') {
          outgoing.push({ id, ciphertext: encryptCloudItem(chosen, key, cfg.owner_id, id) })
          if (choice.conflict && other?.kind === 'page') losingRemote.push({ id, record: other })
        } else if (choice.source === 'remote' && other) incoming.set(id, other)
      }
      // Validate batch limits before any write. Oversize notes fail visibly, never disappear silently.
      const batches: CloudRemoteItem[][] = [[]]
      let batchSize = 2
      for (const item of outgoing) {
        const size = Buffer.byteLength(JSON.stringify(item)) + 1
        if (size > 16 * 1024 * 1024) throw new AppError('Uma nota excede o limite de 16 MB criptografados da nuvem pessoal. Ela continua salva localmente.', 413)
        if (batchSize + size > 24 * 1024 * 1024 || batches.at(-1)!.length >= 100) { batches.push([]); batchSize = 2 }
        batches.at(-1)!.push(item); batchSize += size
      }
      let revision = head.revision
      for (const batch of batches) {
        assertSession()
        revision = (await transport.push(session.access_token, revision, batch)).revision
      }
      assertSession()

      const pages = [], tombstones = [], meta: LibraryMetadata = {}
      for (const [id, record] of incoming) {
        if (record.kind === 'page') { pages.push(record.page); if (record.meta) meta[id] = record.meta }
        else tombstones.push({ entityType: 'page' as const, entityId: id, deletedAt: record.deletedAt })
      }
      const applied = await applyIncomingStandardDelta(userId, {
        pages, tombstones, uploads: [], libraryMeta: meta, preferIncoming: true,
        assertUnchanged: () => {
          const current = localRecords(userId, metadata)
          for (const id of incoming.keys()) if (cloudRecordHash(current.get(id)) !== cloudRecordHash(local.get(id)))
            throw new AppError('Uma nota foi editada durante a sincronização. Sua edição foi preservada; sincronize novamente para conciliar as versões.', 409)
        }
      })
      for (const { id, record } of losingRemote) {
        if (record.kind !== 'page' || !getPage(id, userId)) continue
        const doc = normalizeDoc(record.page.content)
        insertPageRevision({ id: randomUUID(), page_id: id, user_id: userId, title: cleanTitle(record.page.title),
          content_json: JSON.stringify(doc), plain_text: plainText(doc), reason: 'sync-conflict', created_at: now() })
        pruneOldRevisions(id, userId)
      }
      const summary = `${outgoing.length} enviada(s), ${incoming.size} recebida(s)${conflicts ? `, ${conflicts} conflito(s) com versões preservadas` : ''}.`
      db.prepare(`UPDATE cloud_sync_config SET baseline_json=?,last_sync_at=?,last_status='ok',last_summary=? WHERE user_id=?`)
        .run(JSON.stringify(nextBase), now(), summary, userId)
      return { ok: true, pushed: outgoing.length, pulled: incoming.size, deleted: applied.deleted, conflicts, summary, status: { ...await getPersonalCloudStatus(userId), busy: false } }
    } catch (error) {
      const message = error instanceof AppError ? error.message : 'Não foi possível concluir a sincronização. Suas notas continuam salvas neste dispositivo.'
      if (!offlineVault.locked) db.prepare("UPDATE cloud_sync_config SET last_status='error',last_summary=? WHERE user_id=?").run(message, userId)
      if (error instanceof AppError) throw error
      throw new AppError(message, 400)
    } finally { key.fill(0) }
  })
}
