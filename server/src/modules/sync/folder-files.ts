import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync
} from 'node:fs'
import { lstat, readFile, readdir } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DATA_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { atomicPrivateWrite, offlineVault } from '../../persistence/vault-crypto.js'
import { validateOperation, UUID, type FolderOperation } from './folder-model.js'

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
const scanCache = new Map<string, CachedOperation>()
let scanCacheVaultEpoch = -1
export function clearFolderScanCache() {
  scanCache.clear()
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

export async function scanFolder(root: string, workspaceId: string, password?: string) {
  const workspace = verifyFolder(root, workspaceId)
  const vaultEpoch = offlineVault.epoch
  if (scanCacheVaultEpoch !== vaultEpoch || offlineVault.locked) {
    scanCache.clear()
    scanCacheVaultEpoch = vaultEpoch
  }
  const operations: FolderOperation[] = [],
    seenPaths = new Set<string>(),
    operationsRoot = join(root, 'operations')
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
      if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 64 * 1024 * 1024)
        throw new AppError('Arquivo de sincronização inválido ou maior que 64 MB.', 409)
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
        continue
      }
      const bytes = await readFile(path)
      if (bytes.length > 64 * 1024 * 1024)
        throw new AppError('Arquivo de sincronização maior que 64 MB.', 409)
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
      let value: unknown
      try {
        value = offlineVault.importValue(parsed, password)
      } catch {
        throw new AppError(
          'Informe a senha mestra usada no outro computador para abrir os arquivos protegidos desta pasta.',
          409,
          { folderPasswordRequired: true }
        )
      }
      const validated = validateOperation(value, workspaceId)
      scanCache.set(path, {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        workspaceId,
        vaultEpoch,
        protection: workspace.protection,
        op: validated
      })
      operations.push(validated)
    }
  }
  for (const key of scanCache.keys()) {
    if (!seenPaths.has(key)) scanCache.delete(key)
  }
  return operations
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
  if (bytes.length > 64 * 1024 * 1024)
    throw new AppError(
      'Uma nota excede 64 MB por arquivo de sincronização. Ela continua salva neste computador.',
      413
    )
  atomicPrivateWrite(path, bytes)
}
