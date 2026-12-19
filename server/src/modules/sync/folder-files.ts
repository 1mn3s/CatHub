import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  writeSync
} from 'node:fs'
import { lstat, readFile, readdir } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { DATA_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { APP_VERSION } from '../../version.js'
import {
  atomicPrivateWrite,
  offlineVault,
  sealWithKey,
  unsealWithKey,
  type VaultKeys
} from '../../persistence/vault-crypto.js'
import {
  validateAttachment,
  validateAttachmentMeta,
  validateOperation,
  validateSnapshot,
  UUID,
  type FolderAttachment,
  type FolderAttachmentMeta,
  type FolderOperation,
  type FolderSnapshot
} from './folder-model.js'

type Workspace = {
  format: 'cathub-folder-sync'
  version: 1
  id: string
  protection: 'plain' | 'vault'
}
export const WORKSPACE_FILE = 'cathub-sync.json'
const SUBFOLDER = 'CatHub Notas'
type CachedOperation = {
  mtimeMs: number
  size: number
  workspaceId: string
  vaultEpoch: number
  protection: 'plain' | 'vault'
  op: FolderOperation
}
type CachedSnapshot = {
  mtimeMs: number
  size: number
  workspaceId: string
  vaultEpoch: number
  protection: 'plain' | 'vault'
  snapshot: FolderSnapshot
}
const MAX_SCAN_CACHE_ENTRIES = 512
const MAX_SCAN_CACHE_BYTES = 16 * 1024 * 1024
const MAX_SNAPSHOT_CACHE_ENTRIES = 8
const MAX_SNAPSHOT_CACHE_BYTES = 16 * 1024 * 1024
const scanCache = new Map<string, CachedOperation>()
const snapshotCache = new Map<string, CachedSnapshot>()
let scanCacheBytes = 0
let snapshotCacheBytes = 0
let scanCacheVaultEpoch = -1

function setScanCache(path: string, entry: CachedOperation) {
  const prev = scanCache.get(path)
  if (prev) {
    scanCacheBytes -= prev.size
    scanCache.delete(path)
  }
  if (entry.size > MAX_SCAN_CACHE_BYTES) return
  scanCache.set(path, entry)
  scanCacheBytes += entry.size
  while (scanCache.size > MAX_SCAN_CACHE_ENTRIES || scanCacheBytes > MAX_SCAN_CACHE_BYTES) {
    const oldest = scanCache.keys().next().value
    if (!oldest) break
    const dropped = scanCache.get(oldest)
    if (dropped) scanCacheBytes -= dropped.size
    scanCache.delete(oldest)
  }
}

function setSnapshotCache(path: string, entry: CachedSnapshot) {
  const prev = snapshotCache.get(path)
  if (prev) {
    snapshotCacheBytes -= prev.size
    snapshotCache.delete(path)
  }
  if (entry.size > MAX_SNAPSHOT_CACHE_BYTES) return
  snapshotCache.set(path, entry)
  snapshotCacheBytes += entry.size
  while (snapshotCache.size > MAX_SNAPSHOT_CACHE_ENTRIES || snapshotCacheBytes > MAX_SNAPSHOT_CACHE_BYTES) {
    const oldest = snapshotCache.keys().next().value
    if (!oldest) break
    const dropped = snapshotCache.get(oldest)
    if (dropped) snapshotCacheBytes -= dropped.size
    snapshotCache.delete(oldest)
  }
}

export function clearFolderScanCache() {
  scanCache.clear()
  snapshotCache.clear()
  scanCacheBytes = 0
  snapshotCacheBytes = 0
  scanCacheVaultEpoch = -1
}
const IGNORED_METADATA_ENTRIES = new Set([
  '.stfolder',
  '.stignore',
  '.stversions',
  '.ds_store',
  'desktop.ini',
  'thumbs.db'
])
function isIgnoredMetadataEntry(name: string) {
  const lower = name.toLowerCase()
  return (
    IGNORED_METADATA_ENTRIES.has(lower) ||
    lower.startsWith('.syncthing.') ||
    lower.startsWith('~syncthing~')
  )
}
function within(path: string, root: string) {
  const rel = relative(root, path)
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
}
function ensureSeparate(path: string) {
  const data = realpathSync(DATA_DIR),
    target = realpathSync(path)
  if (within(target, data) || within(data, target))
    throw new AppError('Escolha uma pasta separada da pasta de dados do CatHub.', 400)
  return target
}
function safeDirectory(path: string) {
  if (!existsSync(path) || !lstatSync(path).isDirectory() || lstatSync(path).isSymbolicLink())
    throw new AppError(
      'A pasta está indisponível. Verifique o Drive, OneDrive ou Syncthing e mantenha os arquivos disponíveis localmente.',
      409
    )
}
function workspaceAt(root: string): Workspace {
  safeDirectory(root)
  const marker = join(root, WORKSPACE_FILE)
  if (
    !existsSync(marker) ||
    lstatSync(marker).isSymbolicLink() ||
    !lstatSync(marker).isFile() ||
    lstatSync(marker).size > 8192
  )
    throw new AppError(
      'A identificação da pasta está ausente. Aguarde o Drive, OneDrive ou Syncthing concluir a transferência dos arquivos.',
      409
    )
  let value: Workspace
  try {
    value = JSON.parse(readFileSync(marker, 'utf8')) as Workspace
  } catch {
    throw new AppError(
      'A identificação da pasta ainda está incompleta. Tente novamente após o download.',
      409
    )
  }
  if (
    value.format !== 'cathub-folder-sync' ||
    value.version !== 1 ||
    !UUID.test(value.id) ||
    !['plain', 'vault'].includes(value.protection)
  )
    throw new AppError('Esta pasta tem um formato de sincronização incompatível.', 409)
  return value
}
export type FolderInspection = {
  mode: 'existing' | 'new'
  resolvedDir: string
  workspaceId: string | null
  protection: 'plain' | 'vault'
  compatible: boolean
  incompatibleReason: string | null
  deviceCount: number
  operationFiles: number
  snapshotCount: number
  archivedFiles: number
  attachmentsCount: number
  attachmentsBytes: number
}

export function listFolderStats(root: string) {
  let deviceCount = 0
  let operationFiles = 0
  let snapshotCount = 0
  let archivedFiles = 0
  let attachmentsCount = 0
  let attachmentsBytes = 0
  const opsRoot = join(root, 'operations')
  if (existsSync(opsRoot) && lstatSync(opsRoot).isDirectory() && !lstatSync(opsRoot).isSymbolicLink()) {
    for (const dev of readdirSync(opsRoot, { withFileTypes: true })) {
      if (dev.name.startsWith('.') || isIgnoredMetadataEntry(dev.name)) continue
      if (!dev.isDirectory() || dev.isSymbolicLink()) continue
      deviceCount++
      for (const entry of readdirSync(join(opsRoot, dev.name), { withFileTypes: true })) {
        if (entry.name.startsWith('.') || isIgnoredMetadataEntry(entry.name)) continue
        if (entry.isFile() && !entry.isSymbolicLink() && entry.name.toLowerCase().endsWith('.json')) {
          operationFiles++
        }
      }
    }
  }
  const snapRoot = join(root, 'snapshots')
  if (existsSync(snapRoot) && lstatSync(snapRoot).isDirectory() && !lstatSync(snapRoot).isSymbolicLink()) {
    for (const entry of readdirSync(snapRoot, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || isIgnoredMetadataEntry(entry.name)) continue
      if (entry.isFile() && !entry.isSymbolicLink() && entry.name.toLowerCase().endsWith('.json')) {
        snapshotCount++
      }
    }
  }
  const archiveRoot = join(root, 'archive')
  if (existsSync(archiveRoot) && lstatSync(archiveRoot).isDirectory() && !lstatSync(archiveRoot).isSymbolicLink()) {
    for (const snapDir of readdirSync(archiveRoot, { withFileTypes: true })) {
      if (snapDir.name.startsWith('.') || !snapDir.isDirectory() || snapDir.isSymbolicLink()) continue
      const snapPath = join(archiveRoot, snapDir.name)
      for (const dev of readdirSync(snapPath, { withFileTypes: true })) {
        if (dev.name.startsWith('.') || !dev.isDirectory() || dev.isSymbolicLink()) continue
        for (const entry of readdirSync(join(snapPath, dev.name), { withFileTypes: true })) {
          if (entry.isFile() && !entry.isSymbolicLink() && entry.name.toLowerCase().endsWith('.json')) {
            archivedFiles++
          }
        }
      }
    }
  }
  const attRoot = join(root, 'attachments')
  if (existsSync(attRoot) && lstatSync(attRoot).isDirectory() && !lstatSync(attRoot).isSymbolicLink()) {
    for (const entry of readdirSync(attRoot, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || isIgnoredMetadataEntry(entry.name)) continue
      const lower = entry.name.toLowerCase()
      if (!entry.isFile() || entry.isSymbolicLink() || (!lower.endsWith('.json') && !lower.endsWith('.cathub-att')))
        continue
      const stat = lstatSync(join(attRoot, entry.name))
      attachmentsCount++
      attachmentsBytes += stat.size
    }
  }
  return {
    deviceCount,
    operationFiles,
    snapshotCount,
    archivedFiles,
    attachmentsCount,
    attachmentsBytes
  }
}

export function inspectFolderPath(input: unknown): FolderInspection {
  if (
    typeof input !== 'string' ||
    !input.trim() ||
    input.length > 4096 ||
    !isAbsolute(input.trim())
  )
    throw new AppError(
      'Escolha uma pasta existente do Drive, OneDrive ou Syncthing neste computador.',
      400
    )
  const selected = resolve(input.trim())
  safeDirectory(selected)
  const canonical = realpathSync(selected)
  const data = realpathSync(DATA_DIR)
  if (within(canonical, data) || within(data, canonical))
    throw new AppError(
      'A pasta de dados local não pode ser usada como destino da sincronização.',
      400
    )
  const directMarker = existsSync(join(canonical, WORKSPACE_FILE))
  const subPath = join(canonical, SUBFOLDER)
  const root = directMarker ? canonical : subPath
  const marker = join(root, WORKSPACE_FILE)
  if (existsSync(marker)) {
    const workspace = workspaceAt(root)
    const stats = listFolderStats(root)
    const vaultMatch = (workspace.protection === 'vault') === offlineVault.enabled
    const incompatibleReason = vaultMatch
      ? null
      : workspace.protection === 'vault'
        ? 'Esta pasta foi protegida por um cofre. Ative o cofre local antes de conectá-la.'
        : 'Esta pasta usa arquivos legíveis. Com o cofre ativo, escolha uma pasta nova para sincronizar com proteção.'
    return {
      mode: 'existing',
      resolvedDir: root,
      workspaceId: workspace.id,
      protection: workspace.protection,
      compatible: vaultMatch,
      incompatibleReason,
      ...stats
    }
  }
  if (existsSync(root)) {
    safeDirectory(root)
    if (readdirSync(root).some((entry) => !isIgnoredMetadataEntry(entry)))
      throw new AppError(
        'A subpasta CatHub Notas já contém arquivos sem identificação. Escolha uma pasta nova para preservar esses arquivos.',
        409
      )
  }
  return {
    mode: 'new',
    resolvedDir: root,
    workspaceId: null,
    protection: offlineVault.enabled ? 'vault' : 'plain',
    compatible: true,
    incompatibleReason: null,
    deviceCount: 0,
    operationFiles: 0,
    snapshotCount: 0,
    archivedFiles: 0,
    attachmentsCount: 0,
    attachmentsBytes: 0
  }
}

export function connectFolderPath(input: unknown) {
  if (
    typeof input !== 'string' ||
    !input.trim() ||
    input.length > 4096 ||
    !isAbsolute(input.trim())
  )
    throw new AppError(
      'Escolha uma pasta existente do Drive, OneDrive ou Syncthing neste computador.',
      400
    )
  const selected = resolve(input.trim())
  safeDirectory(selected)
  const canonical = realpathSync(selected)
  // Validate the selected directory before creating anything inside it.
  const data = realpathSync(DATA_DIR)
  if (within(canonical, data))
    throw new AppError(
      'A pasta de dados local não pode ser usada como destino da sincronização.',
      400
    )
  let root = existsSync(join(canonical, WORKSPACE_FILE)) ? canonical : join(canonical, SUBFOLDER)
  if (!existsSync(root)) mkdirSync(root)
  root = ensureSeparate(root)
  safeDirectory(root)
  const marker = join(root, WORKSPACE_FILE)
  if (!existsSync(marker)) {
    // Do not adopt another application's folder or files as a sync workspace,
    // while tolerating Syncthing/OS folder markers like .stfolder and .stignore.
    if (readdirSync(root).some((entry) => !isIgnoredMetadataEntry(entry)))
      throw new AppError(
        'A subpasta CatHub Notas já contém arquivos sem identificação. Escolha uma pasta nova para preservar esses arquivos.',
        409
      )
    const value: Workspace = {
      format: 'cathub-folder-sync',
      version: 1,
      id: randomUUID(),
      protection: offlineVault.enabled ? 'vault' : 'plain'
    }
    try {
      writeFileSync(marker, JSON.stringify(value, null, 2), { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    mkdirSync(join(root, 'operations'), { recursive: true })
  }
  const workspace = verifyFolder(root)
  return { root, workspace }
}
export function verifyFolder(root: string, workspaceId?: string) {
  safeDirectory(root)
  if (ensureSeparate(root) !== root)
    throw new AppError('O destino da pasta mudou. Reconecte a pasta escolhida.', 409)
  const workspace = workspaceAt(root)
  if (workspaceId && workspace.id !== workspaceId)
    throw new AppError(
      'Esta pasta pertence a outro espaço de notas. Reconecte a pasta correta.',
      409
    )
  if ((workspace.protection === 'vault') !== offlineVault.enabled)
    throw new AppError(
      workspace.protection === 'vault'
        ? 'Esta pasta foi protegida por um cofre. Ative o cofre local antes de conectá-la.'
        : 'Esta pasta usa arquivos legíveis. Com o cofre ativo, escolha uma pasta nova para sincronizar com proteção.',
      409
    )
  if (offlineVault.enabled) offlineVault.assertUnlocked()
  safeDirectory(join(root, 'operations'))
  return workspace
}

async function parseEncryptedJsonFile(
  path: string,
  maxBytes: number | null,
  password?: string
): Promise<unknown> {
  const bytes = await readFile(path)
  if (maxBytes !== null && bytes.length > maxBytes)
    throw new AppError(`Arquivo de sincronização maior que ${Math.round(maxBytes / (1024 * 1024))} MB.`, 409)
  let parsed: unknown
  try {
    parsed = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new AppError(
      'Um arquivo ainda está sendo transferido ou está corrompido. Aguarde o Drive, OneDrive ou Syncthing e tente novamente.',
      409
    )
  }
  if (
    offlineVault.enabled &&
    (!parsed ||
      typeof parsed !== 'object' ||
      (parsed as { format?: string }).format !== 'cathub-offline-encrypted')
  )
    throw new AppError(
      'A pasta protegida contém um arquivo sem criptografia. Nenhuma nota foi importada.',
      409
    )
  try {
    return offlineVault.importValue(parsed, password)
  } catch {
    throw new AppError(
      'Informe a senha mestra usada no outro computador para abrir os arquivos protegidos desta pasta.',
      409,
      { folderPasswordRequired: true }
    )
  }
}

export async function scanFolderState(root: string, workspaceId: string, password?: string) {
  const workspace = verifyFolder(root, workspaceId)
  const vaultEpoch = offlineVault.epoch
  if (scanCacheVaultEpoch !== vaultEpoch || offlineVault.locked) {
    scanCache.clear()
    snapshotCache.clear()
    scanCacheVaultEpoch = vaultEpoch
  }
  const operations: FolderOperation[] = [],
    snapshots: FolderSnapshot[] = [],
    operationFileMap = new Map<string, string>(),
    seenPaths = new Set<string>(),
    seenSnapshotPaths = new Set<string>(),
    operationsRoot = join(root, 'operations'),
    snapshotsRoot = join(root, 'snapshots')

  if (existsSync(snapshotsRoot)) {
    safeDirectory(snapshotsRoot)
    for (const entry of await readdir(snapshotsRoot, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || isIgnoredMetadataEntry(entry.name)) continue
      if (!entry.name.toLowerCase().endsWith('.json')) continue
      if (!entry.isFile() || entry.isSymbolicLink())
        throw new AppError(
          'Um arquivo de snapshot foi redirecionado. Nenhuma nota foi importada.',
          409
        )
      const path = join(snapshotsRoot, entry.name),
        stat = await lstat(path)
      if (stat.isSymbolicLink() || !stat.isFile())
        throw new AppError('Arquivo de snapshot inválido.', 409)
      seenSnapshotPaths.add(path)
      const cached = snapshotCache.get(path)
      if (
        cached &&
        cached.mtimeMs === stat.mtimeMs &&
        cached.size === stat.size &&
        cached.workspaceId === workspaceId &&
        cached.vaultEpoch === vaultEpoch &&
        cached.protection === workspace.protection
      ) {
        snapshots.push(cached.snapshot)
        continue
      }
      const value = await parseEncryptedJsonFile(path, null, password)
      const validated = validateSnapshot(value, workspaceId)
      setSnapshotCache(path, {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        workspaceId,
        vaultEpoch,
        protection: workspace.protection,
        snapshot: validated
      })
      snapshots.push(validated)
    }
  }
  for (const [key, entry] of snapshotCache) {
    if (!seenSnapshotPaths.has(key)) {
      snapshotCacheBytes -= entry.size
      snapshotCache.delete(key)
    }
  }

  for (const device of await readdir(operationsRoot, { withFileTypes: true })) {
    if (device.name.startsWith('.') || isIgnoredMetadataEntry(device.name)) continue
    const devicePath = join(operationsRoot, device.name)
    if (device.isSymbolicLink())
      throw new AppError('A pasta de sincronização contém um atalho inesperado.', 409)
    if (!device.isDirectory()) continue
    for (const entry of await readdir(devicePath, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || isIgnoredMetadataEntry(entry.name)) continue
      if (!entry.name.toLowerCase().endsWith('.json')) continue
      if (!entry.isFile() || entry.isSymbolicLink())
        throw new AppError(
          'Um arquivo de sincronização foi redirecionado. Nenhuma nota foi importada.',
          409
        )
      const path = join(devicePath, entry.name),
        stat = await lstat(path)
      if (stat.isSymbolicLink() || !stat.isFile())
        throw new AppError('Arquivo de sincronização inválido.', 409)
      seenPaths.add(path)
      const cached = scanCache.get(path)
      if (
        cached &&
        cached.mtimeMs === stat.mtimeMs &&
        cached.size === stat.size &&
        cached.workspaceId === workspaceId &&
        cached.vaultEpoch === vaultEpoch &&
        cached.protection === workspace.protection
      ) {
        operations.push(cached.op)
        operationFileMap.set(cached.op.id, path)
        continue
      }
      const value = await parseEncryptedJsonFile(path, null, password)
      const validated = validateOperation(value, workspaceId)
      setScanCache(path, {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        workspaceId,
        vaultEpoch,
        protection: workspace.protection,
        op: validated
      })
      operations.push(validated)
      operationFileMap.set(validated.id, path)
    }
  }
  for (const key of scanCache.keys()) {
    if (!seenPaths.has(key)) scanCache.delete(key)
  }
  return { operations, snapshots, operationFileMap }
}

export async function scanFolder(root: string, workspaceId: string, password?: string) {
  const state = await scanFolderState(root, workspaceId, password)
  return state.operations
}

export function writeFolderSnapshot(root: string, snapshot: FolderSnapshot) {
  verifyFolder(root, snapshot.workspaceId)
  const directory = join(root, 'snapshots')
  if (!existsSync(directory)) mkdirSync(directory, { recursive: true })
  safeDirectory(directory)
  const path = join(directory, snapshot.id + '.json')
  const bytes = Buffer.from(JSON.stringify(offlineVault.exportValue(snapshot)))
  atomicPrivateWrite(path, bytes)
  return path
}

export function archiveCompactedOperations(
  root: string,
  snapshotId: string,
  filePaths: string[]
) {
  const archiveBase = join(root, 'archive', snapshotId)
  let moved = 0
  for (const src of filePaths) {
    if (!existsSync(src)) continue
    const deviceDirName = basename(dirname(src))
    const fileName = basename(src)
    const destDir = join(archiveBase, deviceDirName)
    mkdirSync(destDir, { recursive: true })
    const dest = join(destDir, fileName)
    try {
      renameSync(src, dest)
      scanCache.delete(src)
      moved++
    } catch {
      /* If another sync provider is holding the file, leave it in place; deduplication keeps it safe. */
    }
  }
  return moved
}

export type FolderDeviceInfo = {
  deviceId: string
  deviceName: string
  appVersion: string
  lastSyncAt: string
  latestSnapshotId: string | null
  pendingChanges: number
  unresolvedConflicts: number
  isCurrentDevice: boolean
  latestOwnOpId: string | null
  knownDeviceHeads: Record<string, string>
}

export function writeDeviceHeartbeat(
  root: string,
  workspaceId: string,
  deviceId: string,
  info: {
    lastSyncAt: string
    latestSnapshotId: string | null
    pendingChanges?: number
    unresolvedConflicts?: number
    appVersion?: string
    latestOwnOpId?: string | null
    knownDeviceHeads?: Record<string, string>
  }
) {
  const dir = join(root, 'devices')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  if (lstatSync(dir).isSymbolicLink()) return
  const payload = {
    format: 'cathub-folder-device',
    version: 1,
    workspaceId,
    deviceId,
    deviceName: hostname() || 'Este computador',
    appVersion: info.appVersion || process.env.npm_package_version || APP_VERSION,
    lastSyncAt: info.lastSyncAt,
    latestSnapshotId: info.latestSnapshotId,
    pendingChanges: info.pendingChanges ?? 0,
    unresolvedConflicts: info.unresolvedConflicts ?? 0,
    latestOwnOpId: info.latestOwnOpId ?? null,
    knownDeviceHeads: info.knownDeviceHeads ?? {}
  }
  try {
    atomicPrivateWrite(join(dir, `${deviceId}.json`), Buffer.from(JSON.stringify(payload, null, 2)))
  } catch {
    /* Non-fatal heartbeat metadata */
  }
}

export function listFolderDevices(
  root: string,
  workspaceId: string,
  ownDeviceId: string
): FolderDeviceInfo[] {
  const dir = join(root, 'devices')
  if (!existsSync(dir)) return []
  try {
    if (!lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink()) return []
    const devices: FolderDeviceInfo[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || isIgnoredMetadataEntry(entry.name)) continue
      if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.toLowerCase().endsWith('.json'))
        continue
      try {
        const raw = JSON.parse(readFileSync(join(dir, entry.name), 'utf8')) as Record<
          string,
          unknown
        >
        if (
          raw.format !== 'cathub-folder-device' ||
          raw.workspaceId !== workspaceId ||
          typeof raw.deviceId !== 'string' ||
          typeof raw.lastSyncAt !== 'string'
        )
          continue
        const knownHeads: Record<string, string> = {}
        if (raw.knownDeviceHeads && typeof raw.knownDeviceHeads === 'object' && !Array.isArray(raw.knownDeviceHeads)) {
          for (const [k, v] of Object.entries(raw.knownDeviceHeads as Record<string, unknown>)) {
            if (typeof v === 'string') knownHeads[k] = v
          }
        }
        devices.push({
          deviceId: raw.deviceId,
          deviceName: typeof raw.deviceName === 'string' && raw.deviceName ? raw.deviceName : raw.deviceId.slice(0, 8),
          appVersion: typeof raw.appVersion === 'string' && raw.appVersion ? raw.appVersion : APP_VERSION,
          lastSyncAt: raw.lastSyncAt,
          latestSnapshotId: typeof raw.latestSnapshotId === 'string' ? raw.latestSnapshotId : null,
          pendingChanges: typeof raw.pendingChanges === 'number' ? raw.pendingChanges : 0,
          unresolvedConflicts: typeof raw.unresolvedConflicts === 'number' ? raw.unresolvedConflicts : 0,
          isCurrentDevice: raw.deviceId === ownDeviceId,
          latestOwnOpId: typeof raw.latestOwnOpId === 'string' ? raw.latestOwnOpId : null,
          knownDeviceHeads: knownHeads
        })
      } catch {
        /* ignore incomplete peer heartbeat */
      }
    }
    return devices.sort((a, b) => Date.parse(b.lastSyncAt) - Date.parse(a.lastSyncAt))
  } catch {
    return []
  }
}

export type FolderModuleName = 'flashcards' | 'planning' | 'preferences'

export type FolderModuleEnvelope<T = unknown> = {
  format: 'cathub-folder-module'
  version: 1
  workspaceId: string
  module: FolderModuleName
  deviceId: string
  updatedAt: string
  data: T
}

export function writeFolderModuleState<T>(
  root: string,
  workspaceId: string,
  moduleName: FolderModuleName,
  deviceId: string,
  data: T,
  updatedAt: string
) {
  verifyFolder(root, workspaceId)
  const dir = join(root, 'modules')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  safeDirectory(dir)
  const envelope: FolderModuleEnvelope<T> = {
    format: 'cathub-folder-module',
    version: 1,
    workspaceId,
    module: moduleName,
    deviceId,
    updatedAt,
    data
  }
  const bytes = Buffer.from(JSON.stringify(offlineVault.exportValue(envelope)))
  if (bytes.length > 32 * 1024 * 1024) {
    throw new AppError(`Módulo "${moduleName}" excede 32 MB na sincronização por pasta.`, 413)
  }
  // Append snapshots: a provider receiving an older copy must never overwrite
  // a newer device state. Logical clocks inside v2 resolve historical copies.
  const state = data as { protocol?: number; generation?: number }
  const suffix = state?.protocol === 2
    ? `-${Number.isSafeInteger(state.generation) && state.generation! > 0 ? String(state.generation).padStart(12, '0') + '-' : ''}${randomUUID()}` : ''
  atomicPrivateWrite(join(dir, `${moduleName}-${deviceId}${suffix}.json`), bytes)
}

export async function readFolderModuleStates<T>(
  root: string,
  workspaceId: string,
  moduleName: FolderModuleName,
  password?: string
): Promise<Array<FolderModuleEnvelope<T>>> {
  verifyFolder(root, workspaceId)
  const dir = join(root, 'modules')
  if (!existsSync(dir)) return []
  safeDirectory(dir)
  const prefix = `${moduleName}-`
  const results: Array<FolderModuleEnvelope<T>> = []
  const files = await readdir(dir, { withFileTypes: true })
  const latest = new Map<string, { generation: number; name: string }>()
  const versioned = new RegExp(`^${moduleName}-([a-f0-9-]{36})-([0-9]{12,16})-([a-f0-9-]{36})\\.json$`)
  for (const entry of files) {
    const match = versioned.exec(entry.name)
    if (!match || !entry.isFile() || entry.isSymbolicLink()) continue
    const generation = Number(match[2])
    if (!Number.isSafeInteger(generation)) continue
    const old = latest.get(match[1])
    if (!old || generation > old.generation || (generation === old.generation && entry.name > old.name)) latest.set(match[1], { generation, name: entry.name })
  }
  for (const entry of files) {
    if (entry.name.startsWith('.') || isIgnoredMetadataEntry(entry.name)) continue
    if (!entry.isFile() || entry.isSymbolicLink()) continue
    if (!entry.name.startsWith(prefix) || !entry.name.toLowerCase().endsWith('.json')) continue
    const deviceId = entry.name.slice(prefix.length, prefix.length + 36)
    const chosen = latest.get(deviceId)
    if (chosen && chosen.name !== entry.name) continue
    const parsed = (await parseEncryptedJsonFile(
      join(dir, entry.name),
      32 * 1024 * 1024,
      password
    )) as FolderModuleEnvelope<T>
    if (chosen && (parsed.deviceId !== deviceId || (parsed.data as { generation?: number })?.generation !== chosen.generation))
      throw new AppError('A versão do módulo não corresponde ao arquivo. Aguarde a transferência.', 409)
    if (
      parsed &&
      parsed.format === 'cathub-folder-module' &&
      parsed.version === 1 &&
      parsed.workspaceId === workspaceId &&
      parsed.module === moduleName &&
      typeof parsed.deviceId === 'string' &&
      typeof parsed.updatedAt === 'string'
    ) {
      results.push(parsed)
    }
  }
  return results.sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))
}

export const ATTACHMENT_CHUNK_SIZE = 256 * 1024
const ATTACHMENT_V2_MAGIC = Buffer.from('CATHUBATT2')
const ATTACHMENT_V2_EXT = '.cathub-att'

export function maxAttachmentTransportBytes(
  maxPlainBytes: number,
  format: 'v1' | 'v2',
  encrypted: boolean
): number {
  if (format === 'v2') {
    const chunkCount = Math.max(1, Math.ceil(maxPlainBytes / ATTACHMENT_CHUNK_SIZE))
    // Each chunk adds 4 bytes length (+ 36 bytes CATHUBV1+IV+GCM tag when encrypted), plus header overhead
    const perChunkOverhead = encrypted ? 48 : 8
    return maxPlainBytes + chunkCount * perChunkOverhead + 64 * 1024
  }
  // Legacy v1 JSON+Base64: plain is ~4/3x; vault encrypts JSON and Base64-encodes a second time (~16/9x)
  if (encrypted) {
    return Math.ceil((maxPlainBytes * 16) / 9) + 256 * 1024
  }
  return Math.ceil((maxPlainBytes * 4) / 3) + 128 * 1024
}

export type FolderAttachmentEntry = {
  kind: 'upload' | 'asset'
  id: string
  fileName: string
  path: string
  sizeBytes: number
  format: 'v1' | 'v2'
}

type AttachmentV2Header = {
  format: 'cathub-folder-attachment-v2'
  version: 2
  workspaceId: string
  kind: 'upload' | 'asset'
  id: string
  chunkSize: number
  chunkCount: number
  protection: 'plain' | 'vault'
  keys?: VaultKeys
  /** Plain metadata object when protection === 'plain'; base64(sealWithKey(JSON)) when 'vault' */
  meta: FolderAttachmentMeta | string
}

function readExactSync(fd: number, length: number, position: number): Buffer {
  const buf = Buffer.allocUnsafe(length)
  let offset = 0
  while (offset < length) {
    const n = readSync(fd, buf, offset, length - offset, position + offset)
    if (n <= 0)
      throw new AppError(
        'Um arquivo de anexo ainda está sendo transferido ou está incompleto. Tente novamente.',
        409
      )
    offset += n
  }
  return buf
}

export function hashFileStreamingSync(filePath: string): { size: number; sha256: string } {
  const hash = createHash('sha256')
  const fd = openSync(filePath, 'r')
  const buf = Buffer.allocUnsafe(ATTACHMENT_CHUNK_SIZE)
  let size = 0
  try {
    while (true) {
      const n = readSync(fd, buf, 0, buf.length, null)
      if (n <= 0) break
      hash.update(buf.subarray(0, n))
      size += n
    }
  } finally {
    closeSync(fd)
  }
  return { size, sha256: hash.digest('hex') }
}

export async function listFolderAttachments(root: string): Promise<{
  entries: FolderAttachmentEntry[]
  totalBytes: number
}> {
  const dir = join(root, 'attachments')
  if (!existsSync(dir)) return { entries: [], totalBytes: 0 }
  safeDirectory(dir)
  const byKey = new Map<string, FolderAttachmentEntry>()
  let totalBytes = 0
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || isIgnoredMetadataEntry(entry.name)) continue
    if (!entry.isFile() || entry.isSymbolicLink()) continue
    const match = /^(upload|asset)-([a-zA-Z0-9_-]{4,100})(\.cathub-att|\.json)$/.exec(entry.name)
    if (!match) continue
    const path = join(dir, entry.name)
    const stat = await lstat(path)
    if (stat.isSymbolicLink() || !stat.isFile()) continue
    totalBytes += stat.size
    const kind = match[1] as 'upload' | 'asset'
    const id = match[2]
    const format: 'v1' | 'v2' = match[3] === ATTACHMENT_V2_EXT ? 'v2' : 'v1'
    const key = `${kind}:${id}`
    const existing = byKey.get(key)
    if (!existing || (existing.format === 'v1' && format === 'v2')) {
      byKey.set(key, {
        kind,
        id,
        fileName: entry.name,
        path,
        sizeBytes: stat.size,
        format
      })
    }
  }
  return { entries: [...byKey.values()], totalBytes }
}

async function readFolderAttachmentV2(
  filePath: string,
  workspaceId: string,
  maxBytes: number,
  password: string | undefined,
  onChunk: (chunk: Buffer) => void
): Promise<FolderAttachmentMeta> {
  const stat = lstatSync(filePath)
  const maxFileBytes = maxAttachmentTransportBytes(maxBytes, 'v2', offlineVault.enabled)
  if (stat.size > maxFileBytes) {
    throw new AppError(
      `Arquivo de sincronização maior que ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      409
    )
  }
  const fd = openSync(filePath, 'r')
  try {
    if (stat.size < 14) {
      throw new AppError('Um arquivo de anexo na pasta de sincronização está incompleto ou inválido.', 409)
    }
    const prefix = readExactSync(fd, 14, 0)
    if (!prefix.subarray(0, 10).equals(ATTACHMENT_V2_MAGIC)) {
      throw new AppError('Formato de anexo incompatível na pasta de sincronização.', 409)
    }
    const headerLen = prefix.readUInt32BE(10)
    if (headerLen < 20 || headerLen > 64 * 1024 || 14 + headerLen > stat.size) {
      throw new AppError('Cabeçalho de anexo inválido na pasta de sincronização.', 409)
    }
    let header: AttachmentV2Header
    try {
      header = JSON.parse(readExactSync(fd, headerLen, 14).toString('utf8')) as AttachmentV2Header
    } catch {
      throw new AppError(
        'Um arquivo de anexo ainda está sendo transferido ou está corrompido. Tente novamente.',
        409
      )
    }
    if (
      !header ||
      header.format !== 'cathub-folder-attachment-v2' ||
      header.version !== 2 ||
      header.workspaceId !== workspaceId ||
      (header.kind !== 'upload' && header.kind !== 'asset') ||
      typeof header.chunkSize !== 'number' ||
      !Number.isInteger(header.chunkSize) ||
      header.chunkSize < 1024 ||
      header.chunkSize > 4 * 1024 * 1024 ||
      typeof header.chunkCount !== 'number' ||
      !Number.isInteger(header.chunkCount) ||
      header.chunkCount < 0 ||
      header.chunkCount > Math.ceil(maxBytes / header.chunkSize) + 1 ||
      (header.protection !== 'plain' && header.protection !== 'vault')
    ) {
      throw new AppError('Um arquivo de anexo na pasta de sincronização está incompleto ou inválido.', 409)
    }
    if (offlineVault.enabled && header.protection !== 'vault') {
      throw new AppError(
        'A pasta protegida contém um anexo sem criptografia. Nenhum anexo foi importado.',
        409
      )
    }
    if (!offlineVault.enabled && header.protection === 'vault') {
      throw new AppError(
        'Esta pasta contém anexos protegidos por cofre. Ative o cofre local antes de importá-los.',
        409
      )
    }

    const decodeStream = async (vaultKey: Buffer | null) => {
      let rawMeta: unknown
      if (header.protection === 'vault') {
        if (!vaultKey || !header.keys || typeof header.meta !== 'string') {
          throw new AppError('Cabeçalho de anexo protegido inválido.', 409)
        }
        try {
          const decryptedMeta = unsealWithKey(
            Buffer.from(header.meta, 'base64'),
            vaultKey,
            `att-v2-meta:${header.keys.id}:${workspaceId}:${header.kind}:${header.id}`
          )
          rawMeta = JSON.parse(decryptedMeta.toString('utf8'))
        } catch {
          throw new AppError(
            'Informe a senha mestra usada no outro computador para abrir os arquivos protegidos desta pasta.',
            409,
            { folderPasswordRequired: true }
          )
        }
      } else {
        rawMeta = header.meta
      }
      const meta = validateAttachmentMeta(rawMeta, workspaceId, maxBytes, 2)
      if (meta.kind !== header.kind || meta.id !== header.id) {
        throw new AppError('Identificação de anexo divergente na pasta de sincronização.', 409)
      }
      const expectedChunks = meta.size === 0 ? 0 : Math.ceil(meta.size / header.chunkSize)
      if (header.chunkCount !== expectedChunks) {
        throw new AppError('Contagem de blocos de anexo inválida na pasta de sincronização.', 409)
      }
      const hasher = createHash('sha256')
      let pos = 14 + headerLen
      let totalPlain = 0
      const lenBuf = Buffer.allocUnsafe(4)
      for (let i = 0; i < header.chunkCount; i++) {
        if (pos + 4 > stat.size) {
          throw new AppError('Um arquivo de anexo ainda está incompleto. Tente novamente.', 409)
        }
        if (readSync(fd, lenBuf, 0, 4, pos) !== 4) {
          throw new AppError('Um arquivo de anexo ainda está incompleto. Tente novamente.', 409)
        }
        pos += 4
        const frameLen = lenBuf.readUInt32BE(0)
        const maxFrame = header.chunkSize + (vaultKey ? 64 : 0)
        if (frameLen === 0 || frameLen > maxFrame || pos + frameLen > stat.size) {
          throw new AppError('Bloco de anexo corrompido ou truncado na pasta de sincronização.', 409)
        }
        const frame = readExactSync(fd, frameLen, pos)
        pos += frameLen
        let plain: Buffer
        if (vaultKey) {
          try {
            plain = unsealWithKey(
              frame,
              vaultKey,
              `att-v2-chunk:${header.keys!.id}:${workspaceId}:${meta.kind}:${meta.id}:${i}:${header.chunkCount}`
            )
          } catch {
            throw new AppError(
              'Bloco de anexo corrompido ou adulterado na pasta de sincronização.',
              409
            )
          }
        } else {
          plain = frame
        }
        totalPlain += plain.length
        if (totalPlain > meta.size || totalPlain > maxBytes) {
          throw new AppError('Tamanho de anexo divergente na pasta de sincronização.', 409)
        }
        hasher.update(plain)
        onChunk(plain)
      }
      if (pos !== stat.size || totalPlain !== meta.size) {
        throw new AppError('Tamanho de anexo divergente na pasta de sincronização.', 409)
      }
      if (hasher.digest('hex') !== meta.sha256) {
        throw new AppError('Integridade de anexo inválida na pasta de sincronização.', 409)
      }
      return meta
    }

    if (header.protection === 'vault') {
      if (!header.keys) {
        throw new AppError('Cabeçalho de anexo protegido inválido.', 409)
      }
      return await offlineVault.withExportKey(header.keys, password, (key) => decodeStream(key))
    }
    return await decodeStream(null)
  } finally {
    closeSync(fd)
  }
}

export async function readFolderAttachment(
  root: string,
  workspaceId: string,
  filePath: string,
  maxBytes: number,
  password?: string
): Promise<{ attachment: FolderAttachmentMeta; bytes: Buffer }> {
  verifyFolder(root, workspaceId)
  if (filePath.toLowerCase().endsWith(ATTACHMENT_V2_EXT)) {
    const chunks: Buffer[] = []
    const attachment = await readFolderAttachmentV2(filePath, workspaceId, maxBytes, password, (c) =>
      chunks.push(c)
    )
    return { attachment, bytes: Buffer.concat(chunks) }
  }
  const maxFileBytes = maxAttachmentTransportBytes(maxBytes, 'v1', offlineVault.enabled)
  const value = await parseEncryptedJsonFile(filePath, maxFileBytes, password)
  const attachment = validateAttachment(value, workspaceId, maxBytes)
  const bytes = Buffer.from(attachment.base64, 'base64')
  if (bytes.length !== attachment.size || bytes.length > maxBytes)
    throw new AppError('Tamanho de anexo divergente na pasta de sincronização.', 409)
  const actualHash = createHash('sha256').update(bytes).digest('hex')
  if (actualHash !== attachment.sha256)
    throw new AppError('Integridade de anexo inválida na pasta de sincronização.', 409)
  return { attachment, bytes }
}

export async function readFolderAttachmentToFile(
  root: string,
  workspaceId: string,
  filePath: string,
  destPath: string,
  maxBytes: number,
  password?: string
): Promise<{ attachment: FolderAttachmentMeta; headBytes: Buffer }> {
  verifyFolder(root, workspaceId)
  mkdirSync(dirname(destPath), { recursive: true })
  const tempPath = `${destPath}.${randomBytes(8).toString('hex')}.tmp`
  const outFd = openSync(tempPath, 'wx', 0o600)
  let headBytes: Buffer = Buffer.alloc(0)
  try {
    let attachment: FolderAttachmentMeta
    if (filePath.toLowerCase().endsWith(ATTACHMENT_V2_EXT)) {
      attachment = await readFolderAttachmentV2(filePath, workspaceId, maxBytes, password, (chunk) => {
        if (headBytes.length < 64) {
          headBytes = Buffer.concat([headBytes, chunk.subarray(0, 64 - headBytes.length)])
        }
        writeSync(outFd, chunk)
      })
    } else {
      const { attachment: v1, bytes } = await readFolderAttachment(
        root,
        workspaceId,
        filePath,
        maxBytes,
        password
      )
      attachment = v1
      headBytes = bytes.subarray(0, 64)
      writeSync(outFd, bytes)
    }
    fsyncSync(outFd)
    closeSync(outFd)
    renameSync(tempPath, destPath)
    return { attachment, headBytes }
  } catch (error) {
    try {
      closeSync(outFd)
    } catch {
      /* already closed */
    }
    if (existsSync(tempPath)) {
      try {
        unlinkSync(tempPath)
      } catch {
        /* ignore */
      }
    }
    throw error
  }
}

async function writeFolderAttachmentV2(
  root: string,
  meta: Omit<FolderAttachmentMeta, 'format' | 'version'>,
  readChunk: (index: number, chunkSize: number) => Buffer | null
): Promise<number> {
  verifyFolder(root, meta.workspaceId)
  const dir = join(root, 'attachments')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  safeDirectory(dir)
  const path = join(dir, `${meta.kind}-${meta.id}${ATTACHMENT_V2_EXT}`)
  if (existsSync(path)) return 0
  if (existsSync(join(dir, `${meta.kind}-${meta.id}.json`))) return 0

  const fullMeta: FolderAttachmentMeta = {
    format: 'cathub-folder-attachment',
    version: 2,
    ...meta
  }
  const chunkCount = meta.size === 0 ? 0 : Math.ceil(meta.size / ATTACHMENT_CHUNK_SIZE)
  const keys = offlineVault.exportKeys()

  const writeWithKey = (vaultKey: Buffer | null) => {
    const header: AttachmentV2Header = {
      format: 'cathub-folder-attachment-v2',
      version: 2,
      workspaceId: meta.workspaceId,
      kind: meta.kind,
      id: meta.id,
      chunkSize: ATTACHMENT_CHUNK_SIZE,
      chunkCount,
      protection: vaultKey ? 'vault' : 'plain',
      ...(vaultKey && keys ? { keys } : {}),
      meta:
        vaultKey && keys
          ? sealWithKey(
              Buffer.from(JSON.stringify(fullMeta), 'utf8'),
              vaultKey,
              `att-v2-meta:${keys.id}:${meta.workspaceId}:${meta.kind}:${meta.id}`
            ).toString('base64')
          : fullMeta
    }
    const headerBytes = Buffer.from(JSON.stringify(header), 'utf8')
    const prefix = Buffer.allocUnsafe(14)
    ATTACHMENT_V2_MAGIC.copy(prefix, 0)
    prefix.writeUInt32BE(headerBytes.length, 10)

    const tempPath = `${path}.${randomBytes(12).toString('hex')}.tmp`
    const fd = openSync(tempPath, 'wx', 0o600)
    let totalWritten = 0
    try {
      writeSync(fd, prefix)
      writeSync(fd, headerBytes)
      totalWritten += prefix.length + headerBytes.length
      const lenBuf = Buffer.allocUnsafe(4)
      for (let i = 0; i < chunkCount; i++) {
        const plain = readChunk(i, ATTACHMENT_CHUNK_SIZE)
        if (!plain || plain.length === 0) {
          throw new AppError('Falha ao ler bloco de anexo durante a sincronização.', 409)
        }
        const frame =
          vaultKey && keys
            ? sealWithKey(
                plain,
                vaultKey,
                `att-v2-chunk:${keys.id}:${meta.workspaceId}:${meta.kind}:${meta.id}:${i}:${chunkCount}`
              )
            : plain
        lenBuf.writeUInt32BE(frame.length, 0)
        writeSync(fd, lenBuf)
        writeSync(fd, frame)
        totalWritten += 4 + frame.length
      }
      fsyncSync(fd)
    } catch (error) {
      try {
        closeSync(fd)
      } catch {
        /* ignore */
      }
      if (existsSync(tempPath)) {
        try {
          unlinkSync(tempPath)
        } catch {
          /* ignore */
        }
      }
      throw error
    }
    closeSync(fd)
    try {
      renameSync(tempPath, path)
    } finally {
      if (existsSync(tempPath)) {
        try {
          unlinkSync(tempPath)
        } catch {
          /* ignore */
        }
      }
    }
    return totalWritten
  }

  if (keys) {
    return await offlineVault.withExportKey(null, undefined, (key) => writeWithKey(key))
  }
  return writeWithKey(null)
}

export async function writeFolderAttachmentFromFile(
  root: string,
  meta: Omit<FolderAttachmentMeta, 'format' | 'version'>,
  sourceFilePath: string
): Promise<number> {
  const srcFd = openSync(sourceFilePath, 'r')
  const readBuf = Buffer.allocUnsafe(ATTACHMENT_CHUNK_SIZE)
  try {
    return await writeFolderAttachmentV2(root, meta, (index, chunkSize) => {
      const n = readSync(srcFd, readBuf, 0, chunkSize, index * chunkSize)
      return n > 0 ? readBuf.subarray(0, n) : null
    })
  } finally {
    closeSync(srcFd)
  }
}

export async function writeFolderAttachmentFromBuffer(
  root: string,
  meta: Omit<FolderAttachmentMeta, 'format' | 'version'>,
  bytes: Buffer
): Promise<number> {
  return await writeFolderAttachmentV2(root, meta, (index, chunkSize) => {
    const start = index * chunkSize
    if (start >= bytes.length) return null
    return bytes.subarray(start, Math.min(bytes.length, start + chunkSize))
  })
}

export function writeFolderAttachment(root: string, attachment: FolderAttachment): number {
  verifyFolder(root, attachment.workspaceId)
  const dir = join(root, 'attachments')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  safeDirectory(dir)
  const path = join(dir, `${attachment.kind}-${attachment.id}.json`)
  if (existsSync(path)) return 0
  const bytes = Buffer.from(JSON.stringify(offlineVault.exportValue(attachment)))
  atomicPrivateWrite(path, bytes)
  return bytes.length
}
export function appendFolderOperation(root: string, operation: FolderOperation) {
  verifyFolder(root, operation.workspaceId)
  const directory = join(root, 'operations', operation.deviceId)
  if (!existsSync(directory)) mkdirSync(directory)
  safeDirectory(directory)
  const path = join(directory, operation.id + '.json')
  if (existsSync(path))
    throw new AppError(
      'Uma versão de sincronização com este identificador já existe. Tente novamente.',
      409
    )
  const bytes = Buffer.from(JSON.stringify(offlineVault.exportValue(operation)))
  atomicPrivateWrite(path, bytes)
}
