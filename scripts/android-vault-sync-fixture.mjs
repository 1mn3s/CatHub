// Invoked by the Android JVM integration test against the real native HTTP relay in E2E vault mode.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const role = process.argv[2] // 'push' | 'pull'
const serverUrl = process.argv[3]
const password = process.argv[4]

const dataDir = mkdtempSync(join(tmpdir(), `cathub-android-vault-${role}-`))
process.env.DATA_DIR = dataDir
process.env.UPLOAD_DIR = join(dataDir, 'uploads')
process.env.CATSTUDY_MODE = 'PERSONAL_LOCAL'
process.env.CATSTUDY_LOCAL_OWNER_ID = ' '
process.env.CATSTUDY_SYNC_PASSWORD = ''
process.env.HOST = '127.0.0.1'
process.env.PUBLIC_ORIGIN = 'http://127.0.0.1:8787'

const { createApp } = await import('../server/src/app.ts')
const { db, closeDb } = await import('../server/src/persistence/connection.ts')

try {
  const app = createApp()
  const base = process.env.PUBLIC_ORIGIN
  const headers = { host: '127.0.0.1:8787', 'content-type': 'application/json', origin: base }
  const localEnv = { incoming: { socket: { remoteAddress: '127.0.0.1' } } }
  const userId = db.prepare('SELECT id FROM users LIMIT 1').get().id

  // Enable offline local vault with the unified master/sync password
  const enable = await app.request(
    `${base}/api/local-vault/enable`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ password })
    },
    localEnv
  )
  assert.equal(enable.status, 200, await enable.clone().text())

  const { updateSyncConfig, runClientSync } = await import('../server/src/modules/sync/service.ts')
  const { listPages } = await import('../server/src/modules/library/repository.ts')

  const saved = updateSyncConfig(userId, {
    role: 'client',
    serverUrl,
    password,
    e2eEnabled: true
  })
  assert.equal(saved.e2eEnabled, true)

  if (role === 'push') {
    const created = await app.request(
      `${base}/api/pages`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: 'Nota secreta do cofre',
          tags: ['cofre'],
          content: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Conteúdo criptografado PC -> Android' }] }]
          }
        })
      },
      localEnv
    )
    assert.equal(created.status, 201)
    const syncRes = await runClientSync(userId)
    assert.equal(syncRes.ok, true)
    assert.equal(syncRes.mode, 'e2e')
    assert.ok(syncRes.pushed >= 2, 'Expected vault policy + encrypted page pushed')
  } else if (role === 'pull') {
    const syncRes = await runClientSync(userId)
    assert.equal(syncRes.ok, true)
    assert.equal(syncRes.mode, 'e2e')
    assert.ok(syncRes.pulled >= 1, 'Expected encrypted page pulled and decrypted')
    const pages = listPages(userId)
    const found = pages.find((p) => p.title === 'Nota secreta do cofre')
    assert.ok(found, 'Decrypted vault note should exist on second PC client')
    assert.ok(found.plain_text.includes('Conteúdo criptografado PC -> Android'))
  } else {
    throw new Error(`Unknown role: ${role}`)
  }
} finally {
  closeDb()
  rmSync(dataDir, { recursive: true, force: true })
}
