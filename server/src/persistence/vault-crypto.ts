import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { AppError } from '../http/errors.js'

const MAGIC = Buffer.from('CATHUBV1')
const CONTAINER = Buffer.from('CATDB001')
type WrappedKey = { kdf: 'scrypt-131072-8-1'; salt: string; data: string }
export type VaultKeys = { version: 1; id: string; password: WrappedKey; recovery: WrappedKey; migrationPending?: boolean }
type Keys = VaultKeys
export type ProtectedExport = { format: 'cathub-offline-encrypted'; version: 1; keys: Keys; data: string }

export function atomicPrivateWrite(path: string, bytes: Uint8Array) {
  mkdirSync(dirname(path), { recursive: true })
  if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new AppError('Arquivo de cofre redirecionado.', 409)
  const temporary = `${path}.${randomBytes(12).toString('hex')}.tmp`
  const fd = openSync(temporary, 'wx', 0o600)
  try { writeFileSync(fd, bytes); fsyncSync(fd) } finally { closeSync(fd) }
  try {
    renameSync(temporary, path)
    if (process.platform !== 'win32') {
      const directory = openSync(dirname(path), 'r')
      try { fsyncSync(directory) } finally { closeSync(directory) }
    }
  } finally { if (existsSync(temporary)) unlinkSync(temporary) }
}
export function sealWithKey(bytes: Uint8Array, key: Buffer, purpose: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(purpose))
  const data = Buffer.concat([cipher.update(bytes), cipher.final()])
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), data])
}
export function unsealWithKey(bytes: Buffer, key: Buffer, purpose: string) {
  if (bytes.length < 36 || !bytes.subarray(0, 8).equals(MAGIC)) throw new AppError('Arquivo criptografado inválido.', 409)
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(8, 20))
    decipher.setAAD(Buffer.from(purpose))
    decipher.setAuthTag(bytes.subarray(20, 36))
    return Buffer.concat([decipher.update(bytes.subarray(36)), decipher.final()])
  } catch { throw new AppError('Senha/chave incorreta ou arquivo criptografado corrompido.', 401) }
}
const seal = sealWithKey
const unseal = unsealWithKey
function derive(password: string, salt: string) {
  if (!/^[a-f0-9]{32}$/.test(salt)) throw new AppError('Parâmetros do cofre inválidos.', 400)
  return scryptSync(password, Buffer.from(salt, 'hex'), 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 })
}
function wrap(key: Buffer, password: string, purpose: string): WrappedKey {
  const salt = randomBytes(16).toString('hex'), derived = derive(password, salt)
  try { return { kdf: 'scrypt-131072-8-1', salt, data: seal(key, derived, purpose).toString('base64') } }
  finally { derived.fill(0) }
}
function unwrap(keys: Keys, secret: string, recovery: boolean) {
  validateKeys(keys)
  const record = recovery ? keys.recovery : keys.password
  const derived = derive(secret, record.salt)
  try { return unseal(Buffer.from(record.data, 'base64'), derived, `key:${keys.id}`) }
  finally { derived.fill(0) }
}
function validateKeys(keys: Keys) {
  if (!keys || keys.version !== 1 || !/^[a-f0-9]{32}$/.test(keys.id) ||
    !keys.password || !keys.recovery || [keys.password, keys.recovery].some(w =>
      w.kdf !== 'scrypt-131072-8-1' || typeof w.salt !== 'string' || !/^[a-f0-9]{32}$/.test(w.salt) || typeof w.data !== 'string' || w.data.length > 200))
    throw new AppError('Cabeçalho do cofre inválido.', 400)
}
export function isEncryptedBytes(bytes: Buffer) { return bytes.subarray(0, 8).equals(MAGIC) }

export class OfflineVault {
  private lockListeners = new Set<() => void>()
  onLock(listener: () => void) { this.lockListeners.add(listener); return () => { this.lockListeners.delete(listener) } }
  private migrationListeners = new Set<() => void>()
  onFileMigration(listener: () => void) { this.migrationListeners.add(listener); return () => { this.migrationListeners.delete(listener) } }
  migrateExternalFiles() { this.assertUnlocked(); for (const listener of this.migrationListeners) listener() }
  readonly path: string
  private key: Buffer | null = null
  private keys: Keys | null = null
  private peerKeyCache = new Map<string, Buffer>()
  epoch = 0
  constructor(readonly root = '') {
    this.path = root ? join(root, 'study-hub.sqlite.vault') : ''
    if (root && existsSync(this.path)) this.keys = this.readHeader()
  }
  private clearPeerKeys() {
    for (const buf of this.peerKeyCache.values()) buf.fill(0)
    this.peerKeyCache.clear()
  }
  private resolvePeerKey(keys: Keys, secret: string, recovery: boolean): Buffer {
    const cacheKey = `${keys.id}:${recovery ? 'r' : 'p'}:${keys.password.salt}:${createHmac('sha256', keys.id).update(secret).digest('hex')}`
    const cached = this.peerKeyCache.get(cacheKey)
    if (cached) {
      this.peerKeyCache.delete(cacheKey)
      this.peerKeyCache.set(cacheKey, cached)
      return cached
    }
    const unwrapped = unwrap(keys, secret, recovery)
    while (this.peerKeyCache.size >= 16) {
      const oldest = this.peerKeyCache.keys().next().value
      if (!oldest) break
      this.peerKeyCache.get(oldest)?.fill(0)
      this.peerKeyCache.delete(oldest)
    }
    this.peerKeyCache.set(cacheKey, unwrapped)
    return unwrapped
  }
  get enabled() { return this.keys !== null }
  get locked() { return this.enabled && !this.key }
  get needsMigration() { return this.keys?.migrationPending === true }
  finishMigration() { if (this.keys) this.keys = { ...this.keys, migrationPending: false } }
  assertUnlocked() { if (this.locked) throw new AppError('Desbloqueie o cofre local.', 423, { vaultLocked: true }) }
  private requireKey() { this.assertUnlocked(); if (!this.key) throw new AppError('Cofre não ativado.', 409); return this.key }
  private readHeader() {
    if (lstatSync(this.path).isSymbolicLink()) throw new AppError('Cofre redirecionado.', 409)
    const fd = openSync(this.path, 'r')
    try {
      const prefix = Buffer.alloc(12)
      if (readSync(fd, prefix, 0, 12, 0) !== 12 || !prefix.subarray(0, 8).equals(CONTAINER)) throw new AppError('Cabeçalho do cofre corrompido.', 409)
      const length = prefix.readUInt32BE(8)
      if (length < 100 || length > 4096) throw new AppError('Cabeçalho do cofre inválido.', 409)
      const data = Buffer.alloc(length)
      if (readSync(fd, data, 0, length, 12) !== length) throw new AppError('Cofre incompleto.', 409)
      const keys = JSON.parse(data.toString()) as Keys
      validateKeys(keys)
      return keys
    } finally { closeSync(fd) }
  }
  initialize(password: string) {
    if (this.enabled) throw new AppError('Cofre já ativado.', 409)
    if (password.length < 12 || password.length > 512) throw new AppError('Use uma senha mestra entre 12 e 512 caracteres.', 400)
    const key = randomBytes(32), recoveryKey = randomBytes(32).toString('hex'), id = randomBytes(16).toString('hex')
    this.keys = { version: 1, id, password: wrap(key, password, `key:${id}`), recovery: wrap(key, recoveryKey, `key:${id}`), migrationPending: true }
    this.key = key
    this.epoch++
    return recoveryKey
  }
  unlock(secret: string, recovery = false) {
    if (!this.keys) throw new AppError('Cofre não ativado.', 409)
    if (!secret || secret.length > 512) throw new AppError('Senha/chave inválida.', 400)
    const key = unwrap(this.keys, secret, recovery)
    if (key.length !== 32) { key.fill(0); throw new AppError('Chave inválida.', 400) }
    this.key?.fill(0)
    this.clearPeerKeys()
    this.key = key
    this.epoch++
  }
  lock() { this.key?.fill(0); this.clearPeerKeys(); this.key = null; this.epoch++; for (const listener of this.lockListeners) listener() }
  matchesPassword(password: string) {
    if (!this.enabled || !password || password.length > 512) return false
    this.assertUnlocked()
    let candidate: Buffer | null = null
    try { candidate = unwrap(this.keys!, password, false); return timingSafeEqual(candidate, this.requireKey()) }
    catch (error) { if (error instanceof AppError && error.status === 401) return false; throw error }
    finally { candidate?.fill(0) }
  }
  cancelUncommittedInitialization() {
    if (existsSync(this.path)) return
    this.lock(); this.keys = null
  }
  changePassword(secret: string, password: string, recovery: boolean, database: Buffer) {
    if (password.length < 12 || password.length > 512 || !secret || secret.length > 512) throw new AppError('Use uma senha mestra entre 12 e 512 caracteres.', 400)
    const verified = unwrap(this.keys!, secret, recovery)
    try {
      if (!timingSafeEqual(verified, this.requireKey())) throw new AppError('Senha/chave incorreta.', 401)
      const previous = this.keys!, recoveryKey = randomBytes(32).toString('hex')
      this.keys = { ...previous, password: wrap(this.requireKey(), password, `key:${previous.id}`), recovery: wrap(this.requireKey(), recoveryKey, `key:${previous.id}`) }
      try { this.saveDatabase(database) } catch (error) { this.keys = previous; throw error }
      return { recoveryKey }
    } finally { verified.fill(0) }
  }
  saveDatabase(bytes: Buffer) {
    const header = Buffer.from(JSON.stringify(this.keys)), prefix = Buffer.alloc(12)
    CONTAINER.copy(prefix); prefix.writeUInt32BE(header.length, 8)
    atomicPrivateWrite(this.path, Buffer.concat([prefix, header, seal(bytes, this.requireKey(), `database:${header.toString()}`)]))
  }
  readDatabase() {
    const bytes = readFileSync(this.path), length = bytes.readUInt32BE(8)
    return unseal(bytes.subarray(12 + length), this.requireKey(), `database:${JSON.stringify(this.keys)}`)
  }
  protect(bytes: Buffer, purpose: string) { return this.enabled ? seal(bytes, this.requireKey(), purpose) : bytes }
  reveal(bytes: Buffer, purpose: string, allowPlain = false) {
    this.assertUnlocked()
    if (this.enabled && !allowPlain && !isEncryptedBytes(bytes)) throw new AppError('Arquivo interno sem criptografia ou corrompido.', 409)
    return isEncryptedBytes(bytes) ? unseal(bytes, this.requireKey(), purpose) : bytes
  }
  exportValue(value: unknown): unknown {
    if (!this.enabled) return value
    return { format: 'cathub-offline-encrypted', version: 1, keys: this.keys!, data: seal(Buffer.from(JSON.stringify(value)), this.requireKey(), `export:${this.keys!.id}`).toString('base64') } satisfies ProtectedExport
  }
  importValue(value: unknown, secret?: string, recovery = false, requireSecret = false): unknown {
    const item = value as ProtectedExport
    if (!item || item.format !== 'cathub-offline-encrypted') return value
    validateKeys(item.keys)
    if (item.version !== 1 || typeof item.data !== 'string') throw new AppError('Backup criptografado inválido.', 400)
    const ownKey = !requireSecret && this.keys?.id === item.keys.id && this.key
    const key = ownKey || (secret ? this.resolvePeerKey(item.keys, secret, recovery) : null)
    if (!key) throw new AppError('Informe a senha mestra usada neste backup.', 401, { backupPasswordRequired: true })
    return JSON.parse(unseal(Buffer.from(item.data, 'base64'), key, `export:${item.keys.id}`).toString())
  }
  exportKeys(): VaultKeys | null {
    if (!this.enabled) return null
    this.assertUnlocked()
    return this.keys
  }
  async withExportKey<T>(
    keys: VaultKeys | null,
    secret: string | undefined,
    fn: (key: Buffer) => Promise<T> | T
  ): Promise<T> {
    if (!keys) {
      return await fn(this.requireKey())
    }
    validateKeys(keys)
    const ownKey = this.keys?.id === keys.id && this.key
    const key = ownKey || (secret ? this.resolvePeerKey(keys, secret, false) : null)
    if (!key) {
      throw new AppError(
        'Informe a senha mestra usada no outro computador para abrir os arquivos protegidos desta pasta.',
        409,
        { folderPasswordRequired: true }
      )
    }
    return await fn(key)
  }
  browserKey() { return createHmac('sha256', this.requireKey()).update('cathub-browser-drafts-v1').digest('base64') }
}
export let offlineVault = new OfflineVault()
export function configureOfflineVault(root: string) { offlineVault = new OfflineVault(root) }
