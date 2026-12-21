import Database from 'better-sqlite3'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { join, relative } from 'node:path'
import { DATA_DIR, UPLOAD_DIR } from '../config.js'
import { AppError } from '../http/errors.js'
import { migrate } from './migrations/index.js'
import { atomicPrivateWrite, configureOfflineVault, isEncryptedBytes, offlineVault } from './vault-crypto.js'

configureOfflineVault(DATA_DIR)
mkdirSync(UPLOAD_DIR, { recursive: true })
const plaintextPath = join(DATA_DIR, 'study-hub.sqlite')
let current: Database.Database | null = null
let releaseLease: (() => void) | null = null
let generation = 0
const statementCache = new Map<string, Database.Statement>()

function configure(raw: Database.Database, memory: boolean) {
  raw.pragma(`journal_mode = ${memory ? 'MEMORY' : 'WAL'}`)
  raw.pragma('synchronous = NORMAL')
  raw.pragma('foreign_keys = ON')
  raw.pragma('busy_timeout = 5000')
  raw.pragma('cache_size = -64000')
  raw.pragma('temp_store = MEMORY')
  if (!memory) {
    raw.pragma('mmap_size = 268435456')
    raw.pragma('wal_autocheckpoint = 1000')
    raw.pragma('journal_size_limit = 67108864')
  }
  migrate(raw)
  // Local recovery only. Keep drafts inside the same encrypted database image.
  raw.exec(`CREATE TABLE IF NOT EXISTS local_page_drafts (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    writer TEXT NOT NULL, revision INTEGER NOT NULL, base_version INTEGER,
    patch TEXT NOT NULL, saved_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, page_id, writer)
  )`)
  return raw
}
if (!offlineVault.enabled) current = configure(new Database(plaintextPath), false)

function active() {
  offlineVault.assertUnlocked()
  if (!current?.open) throw new AppError('Banco local fechado.', 409)
  return current
}
function persist() {
  if (offlineVault.enabled && current?.open && !current.inTransaction) {
    const bytes = current.serialize()
    try { offlineVault.saveDatabase(bytes) } finally { bytes.fill(0) }
  }
}
function lease() {
  if (releaseLease) return
  // A separate empty SQLite file holds only an OS process lock, never notes or
  // keys. The OS releases it immediately even after a crash or Windows kill.
  let handle: Database.Database | null = null
  try {
    handle = new Database(join(DATA_DIR, 'vault-process-lock.sqlite'), { timeout: 0 })
    handle.exec('CREATE TABLE IF NOT EXISTS vault_process_lock (id INTEGER PRIMARY KEY)')
    handle.exec('BEGIN EXCLUSIVE')
    const held = handle
    releaseLease = () => { try { held.exec('ROLLBACK') } finally { held.close() } }
  } catch {
    handle?.close()
    throw new AppError('O cofre já está aberto em outro processo. Feche a outra instância.', 409)
  }
}
function wrapStatement(statement: Database.Statement): Database.Statement {
  const created = generation
  const proxy = new Proxy(statement, {
    get(target, property) {
      if (created !== generation) throw new AppError('Reabra a biblioteca após desbloquear o cofre.', 423, { vaultLocked: true })
      const value = Reflect.get(target, property, target)
      if (typeof value !== 'function') return value
      return (...args: unknown[]) => {
        active()
        if (property === 'iterate' && !target.readonly) throw new AppError('Iteração de escrita não disponível no cofre.', 409)
        const result = value.apply(target, args)
        if (['run', 'get', 'all'].includes(String(property)) && !target.readonly) persist()
        return result === target ? proxy : result
      }
    }
  })
  return proxy
}

// SQL writes, including RETURNING and transactions, reach encrypted disk before
// reporting success. SQLite, its FTS index and revisions stay in memory.
export const db: Database.Database = new Proxy({} as Database.Database, {
  get(_target, property) {
    if (property === 'open') return Boolean(current?.open)
    if (property === 'close') return closeDb
    if (property === 'prepare') return (sql: string) => wrapStatement(active().prepare(sql))
    if (property === 'transaction') return (fn: (...args: any[]) => any) => {
      const invoke = (mode: 'default' | 'deferred' | 'immediate' | 'exclusive', args: any[]) => {
        const result = active().transaction(fn)[mode](...args)
        persist()
        return result
      }
      const wrapped = (...args: any[]) => invoke('default', args)
      return Object.assign(wrapped, Object.fromEntries(['default', 'deferred', 'immediate', 'exclusive'].map(mode => [mode, (...args: any[]) => invoke(mode as 'default', args)])))
    }
    if (property === 'backup' && offlineVault.enabled) return () => { throw new AppError('Use o backup criptografado do cofre.', 409) }
    const raw = active()
    const value = Reflect.get(raw, property, raw)
    if (typeof value !== 'function') return value
    return (...args: unknown[]) => {
      const result = value.apply(raw, args)
      if (property === 'exec' || property === 'pragma') persist()
      return result === raw ? db : result
    }
  }
})
export function stmt(sql: string) {
  let prepared = statementCache.get(sql)
  if (!prepared) { prepared = db.prepare(sql); statementCache.set(sql, prepared) }
  return prepared
}
function closeCurrent() {
  statementCache.clear()
  generation++
  if (current?.open) current.close()
  current = null
}
function memoryDatabase(bytes: Buffer) {
  // Serialized WAL images need the rollback header in SQLite deserialize mode.
  bytes[18] = 1; bytes[19] = 1
  return configure(new Database(bytes), true)
}
function migrateWorkspace() {
  const root = join(DATA_DIR, '.cathub')
  if (!existsSync(root)) return
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === 'assets' || entry.name.endsWith('.lock')) continue
      const path = join(directory, entry.name)
      if (entry.isSymbolicLink()) throw new AppError('Remova links simbólicos do workspace antes de ativar o cofre.', 409)
      if (entry.isDirectory()) visit(path)
      else if (entry.isFile()) {
        const bytes = readFileSync(path)
        try {
          if (!isEncryptedBytes(bytes)) atomicPrivateWrite(path, offlineVault.protect(bytes, 'workspace'))
        } finally { bytes.fill(0) }
      }
    }
  }
  if (lstatSync(root).isSymbolicLink()) throw new AppError('Workspace redirecionado.', 409)
  visit(root)
}
function removePlaintextDatabase() {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const path = plaintextPath + suffix
    if (existsSync(path)) {
      if (relative(DATA_DIR, path).startsWith('..') || lstatSync(path).isSymbolicLink()) throw new AppError('Banco redirecionado.', 409)
      unlinkSync(path)
    }
  }
}
export function enableOfflineVault(password: string) {
  if (offlineVault.enabled) throw new AppError('Cofre já ativado.', 409)
  const raw = active()
  if (raw.inTransaction) throw new AppError('Aguarde as gravações terminarem.', 409)
  if (password.length < 12 || password.length > 512) throw new AppError('Use uma senha mestra entre 12 e 512 caracteres.', 400)
  lease()
  const bytes = raw.serialize()
  const recoveryKey = offlineVault.initialize(password)
  try {
    // Commit a recoverable encrypted snapshot before touching plaintext.
    offlineVault.saveDatabase(bytes)
    closeCurrent()
    current = memoryDatabase(bytes)
    migrateWorkspace()
    offlineVault.migrateExternalFiles()
    removePlaintextDatabase()
    offlineVault.finishMigration()
    persist()
    return { recoveryKey }
  } catch (error) {
    if (!existsSync(offlineVault.path)) offlineVault.cancelUncommittedInitialization()
    else { closeCurrent(); offlineVault.lock() }
    releaseLease?.(); releaseLease = null
    throw error
  } finally { bytes.fill(0) }
}
export function changeOfflineVaultPassword(secret: string, password: string, recovery: boolean) {
  const bytes = active().serialize()
  try { return offlineVault.changePassword(secret, password, recovery, bytes) }
  finally { bytes.fill(0) }
}
export function unlockOfflineVault(secret: string, recovery = false) {
  lease()
  try {
    offlineVault.unlock(secret, recovery)
    const bytes = offlineVault.readDatabase()
    try { closeCurrent(); current = memoryDatabase(bytes) } finally { bytes.fill(0) }
    if (offlineVault.needsMigration) {
      migrateWorkspace()
      offlineVault.migrateExternalFiles()
      removePlaintextDatabase()
      offlineVault.finishMigration()
    } else if (existsSync(plaintextPath)) {
      throw new AppError('Há um banco não criptografado separado nesta pasta. Preserve os dois bancos e feche versões antigas do aplicativo antes de continuar.', 409)
    }
    persist()
  } catch (error) {
    closeCurrent(); offlineVault.lock(); releaseLease?.(); releaseLease = null
    throw error
  }
}
export function lockOfflineVault() {
  if (!offlineVault.enabled) throw new AppError('Cofre não ativado.', 409)
  persist(); closeCurrent(); offlineVault.lock(); releaseLease?.(); releaseLease = null
}
export function closeDb() {
  persist()
  if (!offlineVault.enabled && current?.open) {
    try { current.pragma('wal_checkpoint(TRUNCATE)') } catch { /* ignore */ }
  }
  closeCurrent(); offlineVault.lock(); releaseLease?.(); releaseLease = null
}
