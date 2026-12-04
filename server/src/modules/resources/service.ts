import { createHash } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync
} from 'node:fs'
import { join, basename } from 'node:path'
import { db } from '../../persistence/connection.js'
import { DATA_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { getPluginManifest, getSuiteMemberIds } from '../plugins/registry.js'
import { RESOURCE_CATALOG, getCatalogResource } from './catalog.js'
import type { ResourceCatalogItem } from './catalog.js'
import {
  safeResolveInside,
  sanitizeFileName,
  validateCustomStorageDir,
  validateResourceDownloadUrl
} from './security.js'

export type DownloadStatus =
  | 'idle'
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'installed'
  | 'error'
  | 'cancelled'

export type ResourceTransferState = {
  resourceId: string
  status: DownloadStatus
  downloadedBytes: number
  totalBytes: number
  percent: number
  error: string | null
  updatedAt: string
}

export type InstalledResourceRow = {
  id: string
  user_id: string
  plugin_id: string
  name: string
  version: string
  license: string
  source_url: string | null
  file_name: string
  file_path: string
  size_bytes: number
  sha256: string | null
  verified: number
  source_kind: string
  installed_at: string
  updated_at: string
}

export type ResourceView = {
  id: string
  pluginId: string
  name: string
  description: string
  version: string
  installedVersion: string | null
  updateAvailable: boolean
  category: ResourceCatalogItem['category'] | 'custom'
  format: string
  estimatedSizeBytes: number
  installedSizeBytes: number
  downloadUrl: string | null
  homepageUrl: string | null
  expectedSha256: string | null
  installedSha256: string | null
  verified: boolean
  license: string
  offlineCapable: boolean
  manualImportOnly: boolean
  installed: boolean
  sourceKind: 'catalog' | 'download' | 'manual'
  fileName: string | null
  notes?: string
  transfer: ResourceTransferState | null
}

type ActiveDownload = {
  controller: AbortController
  mode: 'running' | 'pausing' | 'cancelling'
  state: ResourceTransferState
}

const activeDownloads = new Map<string, ActiveDownload>()

function transferKey(userId: string, resourceId: string) {
  return `${userId}:${resourceId}`
}

export function getResourceSettings(userId: string): {
  storageDir: string
  isCustomDir: boolean
  maxDiskMb: number
} {
  const row = db
    .prepare('SELECT storage_dir, max_disk_mb FROM resource_settings WHERE user_id = ?')
    .get(userId) as { storage_dir: string | null; max_disk_mb: number } | undefined
  const defaultDir = join(DATA_DIR, 'plugin-resources')
  const storageDir = row?.storage_dir ? row.storage_dir : defaultDir
  return {
    storageDir,
    isCustomDir: Boolean(row?.storage_dir),
    maxDiskMb: row?.max_disk_mb ?? 10240
  }
}

export function updateResourceSettings(
  userId: string,
  rawBody: unknown
): { storageDir: string; isCustomDir: boolean; maxDiskMb: number } {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const current = getResourceSettings(userId)
  let nextDir: string | null = current.isCustomDir ? current.storageDir : null
  if (body.storageDir === null || body.storageDir === '') {
    nextDir = null
  } else if (typeof body.storageDir === 'string') {
    nextDir = validateCustomStorageDir(body.storageDir)
    mkdirSync(nextDir, { recursive: true })
  }
  const maxDiskMb =
    typeof body.maxDiskMb === 'number' && Number.isFinite(body.maxDiskMb)
      ? Math.max(128, Math.min(1_000_000, Math.round(body.maxDiskMb)))
      : current.maxDiskMb

  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO resource_settings (user_id, storage_dir, max_disk_mb, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       storage_dir = excluded.storage_dir,
       max_disk_mb = excluded.max_disk_mb,
       updated_at = excluded.updated_at`
  ).run(userId, nextDir, maxDiskMb, now)

  return getResourceSettings(userId)
}

export function ensureResourceRoot(userId: string): string {
  const { storageDir } = getResourceSettings(userId)
  mkdirSync(storageDir, { recursive: true })
  return storageDir
}

export async function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
}

export function listResources(userId: string, pluginFilter?: string): {
  resources: ResourceView[]
  storage: {
    storageDir: string
    isCustomDir: boolean
    maxDiskMb: number
    usedBytes: number
    installedCount: number
    byPlugin: Record<string, number>
  }
} {
  const rows = db
    .prepare('SELECT * FROM installed_resources WHERE user_id = ? ORDER BY installed_at DESC')
    .all(userId) as InstalledResourceRow[]
  const installedById = new Map(rows.map((r) => [r.id, r]))
  const seen = new Set<string>()
  const resources: ResourceView[] = []

  const allowedPluginIds = pluginFilter ? new Set(getSuiteMemberIds(pluginFilter)) : null

  for (const item of RESOURCE_CATALOG) {
    if (allowedPluginIds && !allowedPluginIds.has(item.pluginId)) continue
    seen.add(item.id)
    const inst = installedById.get(item.id)
    const live = activeDownloads.get(transferKey(userId, item.id))?.state ?? null
    const fileExists = inst ? existsSync(inst.file_path) : false
    const actualSize = fileExists && inst ? statSync(inst.file_path).size : 0
    resources.push({
      id: item.id,
      pluginId: item.pluginId,
      name: item.name,
      description: item.description,
      version: item.version,
      installedVersion: fileExists && inst ? inst.version : null,
      updateAvailable: Boolean(fileExists && inst && inst.version !== item.version),
      category: item.category,
      format: item.format,
      estimatedSizeBytes: item.estimatedSizeBytes,
      installedSizeBytes: actualSize,
      downloadUrl: item.downloadUrl,
      homepageUrl: item.homepageUrl,
      expectedSha256: item.sha256,
      installedSha256: fileExists && inst ? inst.sha256 : null,
      verified: Boolean(fileExists && inst && inst.verified === 1),
      license: item.license,
      offlineCapable: item.offlineCapable,
      manualImportOnly: Boolean(item.manualImportOnly),
      installed: fileExists,
      sourceKind: fileExists && inst ? (inst.source_kind as 'download' | 'manual') : 'catalog',
      fileName: fileExists && inst ? inst.file_name : null,
      notes: item.notes,
      transfer: live
    })
  }

  // Include custom manually-imported resources not in catalog
  for (const inst of rows) {
    if (seen.has(inst.id)) continue
    if (allowedPluginIds && !allowedPluginIds.has(inst.plugin_id)) continue
    const fileExists = existsSync(inst.file_path)
    const actualSize = fileExists ? statSync(inst.file_path).size : 0
    resources.push({
      id: inst.id,
      pluginId: inst.plugin_id,
      name: inst.name,
      description: 'Recurso importado manualmente pelo usuário.',
      version: inst.version,
      installedVersion: fileExists ? inst.version : null,
      updateAvailable: false,
      category: 'custom',
      format: inst.file_name.includes('.') ? '.' + inst.file_name.split('.').pop() : 'arquivo',
      estimatedSizeBytes: actualSize,
      installedSizeBytes: actualSize,
      downloadUrl: inst.source_url,
      homepageUrl: null,
      expectedSha256: inst.sha256,
      installedSha256: fileExists ? inst.sha256 : null,
      verified: Boolean(fileExists && inst.verified === 1),
      license: inst.license,
      offlineCapable: true,
      manualImportOnly: true,
      installed: fileExists,
      sourceKind: 'manual',
      fileName: fileExists ? inst.file_name : null,
      transfer: null
    })
  }

  let usedBytes = 0
  let installedCount = 0
  const byPlugin: Record<string, number> = {}
  for (const inst of rows) {
    if (!existsSync(inst.file_path)) continue
    const size = statSync(inst.file_path).size
    usedBytes += size
    installedCount++
    byPlugin[inst.plugin_id] = (byPlugin[inst.plugin_id] || 0) + size
  }

  const settings = getResourceSettings(userId)
  return {
    resources,
    storage: {
      ...settings,
      usedBytes,
      installedCount,
      byPlugin
    }
  }
}

export async function startResourceDownload(
  userId: string,
  resourceId: string,
  options?: {
    fetchFn?: typeof fetch
    overrideUrl?: string
    expectedSha256?: string | null
    awaitCompletion?: boolean
  }
): Promise<ResourceTransferState> {
  const item = getCatalogResource(resourceId)
  if (!item) throw new AppError('Recurso não encontrado no catálogo', 404)
  const targetUrl = options?.overrideUrl ?? item.downloadUrl
  if (!targetUrl) {
    throw new AppError(
      'Este recurso requer importação manual ou download no site oficial para respeitar as políticas de origem.',
      400
    )
  }
  if (!options?.overrideUrl) {
    validateResourceDownloadUrl(targetUrl)
  }

  const key = transferKey(userId, resourceId)
  const existing = activeDownloads.get(key)
  if (existing && existing.state.status === 'downloading') {
    return existing.state
  }

  const root = ensureResourceRoot(userId)
  const pluginDir = safeResolveInside(root, sanitizeFileName(item.pluginId))
  mkdirSync(pluginDir, { recursive: true })

  const urlPathName = basename(new URL(targetUrl).pathname) || `${item.id}${item.format}`
  const fileName = sanitizeFileName(urlPathName)
  const finalPath = safeResolveInside(pluginDir, fileName)
  const partPath = `${finalPath}.part`

  const existingOffset = existsSync(partPath) ? statSync(partPath).size : 0
  const controller = new AbortController()
  const state: ResourceTransferState = {
    resourceId,
    status: 'downloading',
    downloadedBytes: existingOffset,
    totalBytes: item.estimatedSizeBytes,
    percent: item.estimatedSizeBytes > 0 ? Math.min(99, Math.round((existingOffset / item.estimatedSizeBytes) * 100)) : 0,
    error: null,
    updatedAt: new Date().toISOString()
  }
  const entry: ActiveDownload = { controller, mode: 'running', state }
  activeDownloads.set(key, entry)

  const fetchImpl = options?.fetchFn ?? fetch
  const runPromise = (async () => {
    try {
      const headers: Record<string, string> = {
        'user-agent': 'CatHub-ResourceManager/1.3 (+https://github.com/cathub)'
      }
      if (existingOffset > 0) {
        headers.Range = `bytes=${existingOffset}-`
      }
      const response = await fetchImpl(targetUrl, {
        headers,
        signal: controller.signal,
        redirect: 'follow'
      })

      if (!response.ok && response.status !== 206) {
        throw new Error(`Servidor respondeu HTTP ${response.status}`)
      }
      if (!response.body) {
        throw new Error('Resposta sem corpo de dados')
      }

      const resumed = response.status === 206 && existingOffset > 0
      const contentLen = Number(response.headers.get('content-length') || 0)
      const totalBytes =
        contentLen > 0
          ? resumed
            ? existingOffset + contentLen
            : contentLen
          : item.estimatedSizeBytes

      state.totalBytes = totalBytes
      let written = resumed ? existingOffset : 0
      const ws = createWriteStream(partPath, { flags: resumed ? 'a' : 'w' })
      const reader = response.body.getReader()

      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (value) {
            await new Promise<void>((resolve, reject) => {
              ws.write(Buffer.from(value), (err) => (err ? reject(err) : resolve()))
            })
            written += value.byteLength
            state.downloadedBytes = written
            state.percent =
              totalBytes > 0 ? Math.min(99, Math.round((written / totalBytes) * 100)) : 0
            state.updatedAt = new Date().toISOString()
          }
        }
      } finally {
        await new Promise<void>((resolve) => ws.end(() => resolve()))
        reader.releaseLock()
      }

      state.status = 'verifying'
      state.updatedAt = new Date().toISOString()
      const digest = await sha256File(partPath)
      const expected = options?.expectedSha256 ?? item.sha256
      if (expected && digest.toLowerCase() !== expected.toLowerCase()) {
        unlinkSync(partPath)
        throw new Error('Falha na verificação de integridade SHA-256: arquivo descartado por segurança.')
      }

      if (existsSync(finalPath)) unlinkSync(finalPath)
      renameSync(partPath, finalPath)
      const finalSize = statSync(finalPath).size
      const now = new Date().toISOString()

      db.prepare(
        `INSERT INTO installed_resources (
          id, user_id, plugin_id, name, version, license, source_url,
          file_name, file_path, size_bytes, sha256, verified, source_kind, installed_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'download', ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET
          version = excluded.version,
          file_name = excluded.file_name,
          file_path = excluded.file_path,
          size_bytes = excluded.size_bytes,
          sha256 = excluded.sha256,
          verified = excluded.verified,
          source_kind = 'download',
          updated_at = excluded.updated_at`
      ).run(
        item.id,
        userId,
        item.pluginId,
        item.name,
        item.version,
        item.license,
        targetUrl,
        fileName,
        finalPath,
        finalSize,
        digest,
        expected ? 1 : 0,
        now,
        now
      )

      state.status = 'installed'
      state.downloadedBytes = finalSize
      state.totalBytes = finalSize
      state.percent = 100
      state.error = null
      state.updatedAt = now
    } catch (err) {
      if (entry.mode === 'pausing') {
        state.status = 'paused'
        state.error = null
        state.updatedAt = new Date().toISOString()
      } else if (entry.mode === 'cancelling') {
        if (existsSync(partPath)) {
          try {
            unlinkSync(partPath)
          } catch {}
        }
        state.status = 'cancelled'
        state.downloadedBytes = 0
        state.percent = 0
        state.error = null
        state.updatedAt = new Date().toISOString()
      } else {
        state.status = 'error'
        state.error = err instanceof Error ? err.message : 'Erro desconhecido no download'
        state.updatedAt = new Date().toISOString()
      }
    }
  })()

  if (options?.awaitCompletion) {
    await runPromise
  }
  return state
}

export function pauseResourceDownload(userId: string, resourceId: string): ResourceTransferState {
  const key = transferKey(userId, resourceId)
  const entry = activeDownloads.get(key)
  if (!entry || entry.state.status !== 'downloading') {
    throw new AppError('Nenhum download ativo para pausar', 400)
  }
  entry.mode = 'pausing'
  entry.controller.abort()
  entry.state.status = 'paused'
  entry.state.updatedAt = new Date().toISOString()
  return entry.state
}

export function cancelResourceDownload(userId: string, resourceId: string): ResourceTransferState {
  const key = transferKey(userId, resourceId)
  const entry = activeDownloads.get(key)
  if (entry) {
    entry.mode = 'cancelling'
    entry.controller.abort()
    entry.state.status = 'cancelled'
    entry.state.downloadedBytes = 0
    entry.state.percent = 0
    entry.state.updatedAt = new Date().toISOString()
    return entry.state
  }
  return {
    resourceId,
    status: 'cancelled',
    downloadedBytes: 0,
    totalBytes: 0,
    percent: 0,
    error: null,
    updatedAt: new Date().toISOString()
  }
}

export async function importManualResource(
  userId: string,
  params: {
    pluginId: string
    resourceId?: string
    name?: string
    version?: string
    license?: string
    fileName: string
    buffer: Buffer
  }
) {
  if (!getPluginManifest(params.pluginId)) {
    throw new AppError('Plugin informado não existe', 400)
  }
  if (!params.buffer || params.buffer.byteLength === 0) {
    throw new AppError('Arquivo vazio não pode ser importado', 400)
  }

  const catalogMatch = params.resourceId ? getCatalogResource(params.resourceId) : undefined
  const id = catalogMatch
    ? catalogMatch.id
    : `manual-${sanitizeFileName(params.pluginId)}-${Date.now()}`
  const safeName = sanitizeFileName(params.fileName)
  const root = ensureResourceRoot(userId)
  const pluginDir = safeResolveInside(root, sanitizeFileName(params.pluginId))
  mkdirSync(pluginDir, { recursive: true })
  const destPath = safeResolveInside(pluginDir, safeName)

  await new Promise<void>((resolve, reject) => {
    const ws = createWriteStream(destPath)
    ws.on('finish', resolve)
    ws.on('error', reject)
    ws.end(params.buffer)
  })

  const digest = await sha256File(destPath)
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO installed_resources (
      id, user_id, plugin_id, name, version, license, source_url,
      file_name, file_path, size_bytes, sha256, verified, source_kind, installed_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 1, 'manual', ?, ?)
    ON CONFLICT(user_id, id) DO UPDATE SET
      name = excluded.name,
      version = excluded.version,
      license = excluded.license,
      file_name = excluded.file_name,
      file_path = excluded.file_path,
      size_bytes = excluded.size_bytes,
      sha256 = excluded.sha256,
      verified = 1,
      source_kind = 'manual',
      updated_at = excluded.updated_at`
  ).run(
    id,
    userId,
    params.pluginId,
    params.name?.trim() || catalogMatch?.name || safeName,
    params.version?.trim() || catalogMatch?.version || 'local',
    params.license?.trim() || catalogMatch?.license || 'User-provided',
    safeName,
    destPath,
    params.buffer.byteLength,
    digest,
    now,
    now
  )

  return {
    id,
    pluginId: params.pluginId,
    fileName: safeName,
    sizeBytes: params.buffer.byteLength,
    sha256: digest,
    verified: true
  }
}

export function deleteInstalledResource(userId: string, resourceId: string): { deleted: boolean } {
  const row = db
    .prepare('SELECT file_path FROM installed_resources WHERE user_id = ? AND id = ?')
    .get(userId, resourceId) as { file_path: string } | undefined
  if (!row) throw new AppError('Recurso instalado não encontrado', 404)

  const root = ensureResourceRoot(userId)
  // Guard against deleting anything outside configured root
  try {
    const safePath = safeResolveInside(root, row.file_path.replace(root, '').replace(/^[/\\]+/, ''))
    if (existsSync(safePath)) unlinkSync(safePath)
    if (existsSync(`${safePath}.part`)) unlinkSync(`${safePath}.part`)
  } catch {
    // Still remove DB record even if user moved storage dir
  }

  db.prepare('DELETE FROM installed_resources WHERE user_id = ? AND id = ?').run(userId, resourceId)
  activeDownloads.delete(transferKey(userId, resourceId))
  return { deleted: true }
}

export function readInstalledResourceFile(userId: string, resourceId: string): {
  filePath: string
  fileName: string
  sizeBytes: number
} {
  const row = db
    .prepare('SELECT file_path, file_name, size_bytes FROM installed_resources WHERE user_id = ? AND id = ?')
    .get(userId, resourceId) as { file_path: string; file_name: string; size_bytes: number } | undefined
  if (!row || !existsSync(row.file_path)) {
    throw new AppError('Arquivo de recurso não encontrado no disco', 404)
  }
  return {
    filePath: row.file_path,
    fileName: row.file_name,
    sizeBytes: statSync(row.file_path).size
  }
}

export function scanStorageUsage(dirPath: string): number {
  if (!existsSync(dirPath)) return 0
  let total = 0
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const full = join(dirPath, entry.name)
    if (entry.isDirectory()) total += scanStorageUsage(full)
    else if (entry.isFile()) total += statSync(full).size
  }
  return total
}
