import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual
} from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  isSealedSecretEnvelope,
  sealSecretPayload,
  unsealSecretPayload
} from '../../persistence/secret-store.js'

const PROJECT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
function resolveDefaultDataDir(): string {
  return resolve(PROJECT_DIR, process.env.DATA_DIR || './data')
}

export type EncryptedEnvelope = {
  v: 1
  alg: 'aes-256-gcm'
  salt: string
  iv: string
  tag: string
  data: string
}

export function hashSyncPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 32).toString('hex')
  return `scrypt$${salt}$${derived}`
}

export function verifySyncPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash) return false
  const parts = storedHash.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const [, salt, hex] = parts
  try {
    const expected = Buffer.from(hex, 'hex')
    const actual = scryptSync(password, salt, expected.length)
    return expected.length === actual.length && timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

export function encryptWithPassphrase(plainText: string, passphrase: string, fixedSalt?: string): EncryptedEnvelope {
  const salt = fixedSalt || randomBytes(16).toString('hex')
  const key = scryptSync(passphrase, salt, 32)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    v: 1,
    alg: 'aes-256-gcm',
    salt,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64')
  }
}

export function decryptWithPassphrase(envelope: EncryptedEnvelope, passphrase: string): string {
  if (!envelope || envelope.v !== 1 || envelope.alg !== 'aes-256-gcm') {
    throw new Error('Envelope criptografado inválido.')
  }
  const key = scryptSync(passphrase, envelope.salt, 32)
  const iv = Buffer.from(envelope.iv, 'base64')
  const tag = Buffer.from(envelope.tag, 'base64')
  const data = Buffer.from(envelope.data, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()])
  return decrypted.toString('utf8')
}

// Legacy v1 key derivation kept only to decrypt older saved sync passwords transparently.
function legacyLocalSecretKey(userId: string, deviceId: string): Buffer {
  return createHash('sha256').update(`cathub-sync-secret:${userId}:${deviceId}`).digest()
}

export function sealClientPassword(
  password: string,
  userId: string,
  deviceId: string,
  dataDir?: string
): string {
  if (!password) return ''
  const envelope = sealSecretPayload(
    password,
    dataDir || resolveDefaultDataDir(),
    `sync-client:${userId}:${deviceId}`
  )
  return JSON.stringify(envelope)
}

export function unsealClientPassword(
  sealed: string,
  userId: string,
  deviceId: string,
  dataDir?: string
): string {
  if (!sealed) return ''
  try {
    const parsed = JSON.parse(sealed) as Record<string, unknown>
    if (isSealedSecretEnvelope(parsed)) {
      return unsealSecretPayload(
        parsed,
        dataDir || resolveDefaultDataDir(),
        `sync-client:${userId}:${deviceId}`
      )
    }
    if (
      parsed &&
      parsed.v === 1 &&
      typeof parsed.iv === 'string' &&
      typeof parsed.tag === 'string' &&
      typeof parsed.data === 'string'
    ) {
      const key = legacyLocalSecretKey(userId, deviceId)
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'base64'))
      decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'))
      const dec = Buffer.concat([
        decipher.update(Buffer.from(parsed.data, 'base64')),
        decipher.final()
      ])
      return dec.toString('utf8')
    }
    return ''
  } catch {
    return ''
  }
}

type SyncTokenRecord = {
  userId: string
  deviceId: string
  mode: 'standard' | 'e2e'
  expiresAt: number
  vaultProtocol: number
}

const TOKEN_TTL_MS = 15 * 60 * 1000
const syncTokens = new Map<string, SyncTokenRecord>()

export function issueSyncToken(userId: string, deviceId: string, mode: 'standard' | 'e2e', vaultProtocol = 0): string {
  const nowMs = Date.now()
  if (syncTokens.size > 200) {
    for (const [k, rec] of syncTokens) {
      if (rec.expiresAt <= nowMs) syncTokens.delete(k)
    }
  }
  const token = randomBytes(32).toString('base64url')
  syncTokens.set(token, { userId, deviceId, mode, vaultProtocol, expiresAt: nowMs + TOKEN_TTL_MS })
  return token
}

export function verifySyncToken(token: string | undefined): SyncTokenRecord | null {
  if (!token) return null
  const rec = syncTokens.get(token)
  if (!rec) return null
  if (rec.expiresAt <= Date.now()) {
    syncTokens.delete(token)
    return null
  }
  return rec
}
