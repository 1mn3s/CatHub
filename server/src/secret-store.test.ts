import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  clearSecretStoreCache,
  getSecretStoreStatus
} from './persistence/secret-store.js'
import {
  deleteUserCloudKeys,
  readStoredCloudKey,
  writeCloudApiKey
} from './modules/ai/cloud-providers.js'
import { sealClientPassword, unsealClientPassword } from './modules/sync/crypto.js'

const ROOT_DIR = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const tempDirs: string[] = []

function makeTempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

describe('OS-backed secret store, encrypted AI keys, sync password sealing & backup inventory', () => {
  after(() => {
    clearSecretStoreCache()
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('encrypts AI cloud keys at rest with atomic writes and uses OS credential store on Windows', () => {
    const dir = makeTempDir('cathub-secret-ai-')
    const apiKey = 'sk-test-super-secret-ai-key-987654321'

    writeCloudApiKey('user-1', 'openai', apiKey, dir)

    const rawFile = readFileSync(join(dir, 'ai-cloud-keys.json'), 'utf8')
    assert.equal(rawFile.includes(apiKey), false, 'API key must never be stored in plaintext on disk')

    const parsed = JSON.parse(rawFile) as { v: number; alg: string; backend: string }
    assert.equal(parsed.v, 2)
    assert.equal(parsed.alg, 'aes-256-gcm')

    // No lingering atomic temp files
    const entries = readdirSync(dir)
    assert.equal(entries.some((f) => f.includes('.tmp.')), false)

    // On Windows, verify DPAPI OS protection is active
    if (process.platform === 'win32' && !process.env.CATSTUDY_MASTER_KEY && process.env.CATSTUDY_SECRET_STORE !== 'file') {
      const status = getSecretStoreStatus(dir)
      assert.equal(status.backend, 'windows-dpapi')
      assert.equal(status.osProtected, true)
      assert.equal(entries.includes('.cathub-master.dpapi'), true)
    }

    // Reload after clearing in-memory cache to prove persisted OS-backed key unseals properly
    clearSecretStoreCache()
    assert.equal(readStoredCloudKey('user-1', 'openai', dir), apiKey)

    deleteUserCloudKeys('user-1', dir)
    assert.equal(readStoredCloudKey('user-1', 'openai', dir), '')
  })

  it('transparently reads and upgrades legacy plaintext ai-cloud-keys.json', () => {
    const dir = makeTempDir('cathub-secret-legacy-')
    const legacyKey = 'AIzaSyLegacyPlaintextKey123456'
    writeFileSync(
      join(dir, 'ai-cloud-keys.json'),
      JSON.stringify({ 'user-legacy': { gemini: legacyKey } }, null, 2),
      'utf8'
    )

    assert.equal(readStoredCloudKey('user-legacy', 'gemini', dir), legacyKey)

    // File on disk should now be upgraded to sealed v2 envelope
    const upgradedRaw = readFileSync(join(dir, 'ai-cloud-keys.json'), 'utf8')
    assert.equal(upgradedRaw.includes(legacyKey), false)
    assert.equal(JSON.parse(upgradedRaw).v, 2)
  })

  it('seals sync client password with device secret store (not derivable from userId+deviceId alone) and reads legacy v1', () => {
    const dirA = makeTempDir('cathub-secret-sync-a-')
    const dirB = makeTempDir('cathub-secret-sync-b-')
    const userId = 'u-sync-1'
    const deviceId = 'dev-sync-1'
    const secret = 'sync-passphrase-xyz!'

    const sealed = sealClientPassword(secret, userId, deviceId, dirA)
    const env = JSON.parse(sealed) as { v: number; alg: string }
    assert.equal(env.v, 2)
    assert.equal(env.alg, 'aes-256-gcm')

    // Decrypts on the same device/dataDir
    assert.equal(unsealClientPassword(sealed, userId, deviceId, dirA), secret)

    // Cannot decrypt on a different device/dataDir even with identical userId + deviceId
    assert.equal(unsealClientPassword(sealed, userId, deviceId, dirB), '')

    // Legacy v1 backward compatibility
    const legacyKey = createHash('sha256').update(`cathub-sync-secret:${userId}:${deviceId}`).digest()
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', legacyKey, iv)
    const enc = Buffer.concat([cipher.update('legacy-sync-pw', 'utf8'), cipher.final()])
    const legacySealed = JSON.stringify({
      v: 1,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: enc.toString('base64')
    })
    assert.equal(unsealClientPassword(legacySealed, userId, deviceId, dirA), 'legacy-sync-pw')
  })

  it('documents explicit backup inventory in backup-local.mjs', () => {
    const script = readFileSync(join(ROOT_DIR, 'scripts', 'backup-local.mjs'), 'utf8')
    assert.match(script, /inventory:\s*\{/)
    assert.match(script, /included:/)
    assert.match(script, /excluded:/)
    assert.match(script, /ai-cloud-keys\.json/)
    assert.match(script, /requiresReentryAfterRestore:/)
  })
})
