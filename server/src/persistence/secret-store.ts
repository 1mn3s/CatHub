import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'

export type SecretStoreBackend =
  | 'windows-dpapi'
  | 'macos-keychain'
  | 'linux-secret-service'
  | 'env-key'
  | 'local-keyfile'

export type SealedSecretEnvelope = {
  v: 2
  alg: 'aes-256-gcm'
  backend: SecretStoreBackend
  iv: string
  tag: string
  data: string
}

type CachedKey = {
  key: Buffer
  backend: SecretStoreBackend
}

const KEY_CACHE = new Map<string, CachedKey>()

/** Writes a file atomically via a sibling temp file + rename (mode 0600 on POSIX). */
export function writeFileAtomic(targetPath: string, content: string | Buffer, mode = 0o600) {
  const dir = dirname(targetPath)
  mkdirSync(dir, { recursive: true })
  const tmpPath = `${targetPath}.tmp.${process.pid}.${randomBytes(6).toString('hex')}`
  try {
    writeFileSync(tmpPath, content, { mode })
    renameSync(tmpPath, targetPath)
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath)
    } catch {
      // ignore cleanup error
    }
    throw err
  }
}

function keyScopeId(dataDir: string): string {
  return createHash('sha256').update(resolve(dataDir)).digest('hex').slice(0, 16)
}

function tryLoadEnvMasterKey(): Buffer | null {
  const raw = process.env.CATSTUDY_MASTER_KEY?.trim()
  if (!raw) return null
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex')
  return createHash('sha256').update(`cathub-env-master:${raw}`).digest()
}

function windowsDpapiProtect(plainBase64: string): string {
  const script = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Security',
    '$bytes = [Convert]::FromBase64String($env:CATHUB_DPAPI_IN)',
    '$out = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::Out.Write([Convert]::ToBase64String($out))'
  ].join('; ')
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
      env: { ...process.env, CATHUB_DPAPI_IN: plainBase64 }
    }
  ).trim()
}

function windowsDpapiUnprotect(protectedBase64: string): string {
  const script = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Security',
    '$bytes = [Convert]::FromBase64String($env:CATHUB_DPAPI_IN)',
    '$out = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::Out.Write([Convert]::ToBase64String($out))'
  ].join('; ')
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
      env: { ...process.env, CATHUB_DPAPI_IN: protectedBase64 }
    }
  ).trim()
}

function tryWindowsDpapiKey(dataDir: string): Buffer | null {
  if (process.platform !== 'win32') return null
  const dpapiFile = join(dataDir, '.cathub-master.dpapi')
  try {
    if (existsSync(dpapiFile)) {
      const protectedB64 = readFileSync(dpapiFile, 'utf8').trim()
      if (protectedB64) {
        const plainB64 = windowsDpapiUnprotect(protectedB64)
        const key = Buffer.from(plainB64, 'base64')
        if (key.length === 32) return key
      }
    }
    const fresh = randomBytes(32)
    const protectedB64 = windowsDpapiProtect(fresh.toString('base64'))
    if (!protectedB64) return null
    writeFileAtomic(dpapiFile, protectedB64 + '\n', 0o600)
    return fresh
  } catch {
    return null
  }
}

function tryMacOsKeychainKey(dataDir: string): Buffer | null {
  if (process.platform !== 'darwin') return null
  const service = 'com.cathub.master-key'
  const account = `cathub-${keyScopeId(dataDir)}`
  try {
    const existing = execFileSync(
      'security',
      ['find-generic-password', '-s', service, '-a', account, '-w'],
      { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim()
    const key = Buffer.from(existing, 'hex')
    if (key.length === 32) return key
  } catch {
    // Not stored yet
  }
  try {
    const fresh = randomBytes(32)
    execFileSync(
      'security',
      ['add-generic-password', '-U', '-s', service, '-a', account, '-w', fresh.toString('hex')],
      { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'ignore', 'ignore'] }
    )
    return fresh
  } catch {
    return null
  }
}

function tryLinuxSecretServiceKey(dataDir: string): Buffer | null {
  if (process.platform !== 'linux') return null
  const scope = keyScopeId(dataDir)
  try {
    const existing = execFileSync(
      'secret-tool',
      ['lookup', 'application', 'cathub', 'scope', scope],
      { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim()
    const key = Buffer.from(existing, 'hex')
    if (key.length === 32) return key
  } catch {
    // Not stored yet or secret-tool unavailable
  }
  try {
    const fresh = randomBytes(32)
    execFileSync(
      'secret-tool',
      ['store', '--label=CatHub Master Key', 'application', 'cathub', 'scope', scope],
      {
        input: fresh.toString('hex'),
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['pipe', 'ignore', 'ignore']
      }
    )
    return fresh
  } catch {
    return null
  }
}

function loadOrCreateLocalKeyfile(dataDir: string): Buffer {
  const keyFile = join(dataDir, '.cathub-master.key')
  if (existsSync(keyFile)) {
    try {
      const hex = readFileSync(keyFile, 'utf8').trim()
      const key = Buffer.from(hex, 'hex')
      if (key.length === 32) return key
    } catch {
      // regenerate below
    }
  }
  const fresh = randomBytes(32)
  writeFileAtomic(keyFile, fresh.toString('hex') + '\n', 0o600)
  return fresh
}

export function clearSecretStoreCache() {
  KEY_CACHE.clear()
}

export function getMasterKey(dataDir: string): CachedKey {
  const normalized = resolve(dataDir)
  const cached = KEY_CACHE.get(normalized)
  if (cached) return cached

  mkdirSync(normalized, { recursive: true })

  const envKey = tryLoadEnvMasterKey()
  if (envKey) {
    const entry: CachedKey = { key: envKey, backend: 'env-key' }
    KEY_CACHE.set(normalized, entry)
    return entry
  }

  const preferFileOnly = process.env.CATSTUDY_SECRET_STORE === 'file'
  if (!preferFileOnly) {
    const winKey = tryWindowsDpapiKey(normalized)
    if (winKey) {
      const entry: CachedKey = { key: winKey, backend: 'windows-dpapi' }
      KEY_CACHE.set(normalized, entry)
      return entry
    }
    const macKey = tryMacOsKeychainKey(normalized)
    if (macKey) {
      const entry: CachedKey = { key: macKey, backend: 'macos-keychain' }
      KEY_CACHE.set(normalized, entry)
      return entry
    }
    const linuxKey = tryLinuxSecretServiceKey(normalized)
    if (linuxKey) {
      const entry: CachedKey = { key: linuxKey, backend: 'linux-secret-service' }
      KEY_CACHE.set(normalized, entry)
      return entry
    }
  }

  const fallbackKey = loadOrCreateLocalKeyfile(normalized)
  const entry: CachedKey = { key: fallbackKey, backend: 'local-keyfile' }
  KEY_CACHE.set(normalized, entry)
  return entry
}

export function getSecretStoreStatus(dataDir: string): {
  backend: SecretStoreBackend
  osProtected: boolean
} {
  const { backend } = getMasterKey(dataDir)
  return {
    backend,
    osProtected:
      backend === 'windows-dpapi' ||
      backend === 'macos-keychain' ||
      backend === 'linux-secret-service'
  }
}

function derivePurposeKey(masterKey: Buffer, purpose: string): Buffer {
  return createHash('sha256').update(masterKey).update(':').update(purpose).digest()
}

export function sealSecretPayload(
  plainText: string,
  dataDir: string,
  purpose = 'default'
): SealedSecretEnvelope {
  const { key, backend } = getMasterKey(dataDir)
  const derived = derivePurposeKey(key, purpose)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', derived, iv)
  const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    v: 2,
    alg: 'aes-256-gcm',
    backend,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: enc.toString('base64')
  }
}

export function isSealedSecretEnvelope(value: unknown): value is SealedSecretEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const rec = value as Record<string, unknown>
  return (
    rec.v === 2 &&
    rec.alg === 'aes-256-gcm' &&
    typeof rec.iv === 'string' &&
    typeof rec.tag === 'string' &&
    typeof rec.data === 'string'
  )
}

export function unsealSecretPayload(
  envelope: SealedSecretEnvelope,
  dataDir: string,
  purpose = 'default'
): string {
  const { key } = getMasterKey(dataDir)
  const derived = derivePurposeKey(key, purpose)
  const decipher = createDecipheriv('aes-256-gcm', derived, Buffer.from(envelope.iv, 'base64'))
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'))
  const dec = Buffer.concat([
    decipher.update(Buffer.from(envelope.data, 'base64')),
    decipher.final()
  ])
  return dec.toString('utf8')
}
