// Invoked by the Android JVM integration test against the real native HTTP relay.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dataDir = mkdtempSync(join(tmpdir(), 'cathub-android-client-'))
process.env.DATA_DIR = dataDir
process.env.CATSTUDY_MODE = 'AUTHENTICATED'
process.env.HOST = '127.0.0.1'
process.env.PUBLIC_ORIGIN = 'http://127.0.0.1:8787'
const { createApp } = await import('../server/src/app.ts')
const { db, closeDb } = await import('../server/src/persistence/connection.ts')
try {
  const app = createApp()
  const setup = await app.request('/api/auth/setup', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: process.env.PUBLIC_ORIGIN },
    body: JSON.stringify({ username: 'android-test', password: 'Testing!2026' })
  })
  assert.equal(setup.status, 201)
  const status = await setup.json()
  const cookie = setup.headers.get('set-cookie').split(';')[0]
  const { updateSyncConfig, runClientSync, getSyncStatus } = await import('../server/src/modules/sync/service.ts')
  const { listPages } = await import('../server/src/modules/library/repository.ts')
  const saved = updateSyncConfig(status.user.id, {
    role: 'client', serverUrl: process.argv[2], password: process.argv[3], autoSyncMinutes: 5
  })
  assert.equal(saved.autoSyncMinutes, 0)
  db.prepare('UPDATE sync_config SET auto_sync_minutes=15 WHERE user_id=?').run(status.user.id)
  assert.equal(getSyncStatus(status.user.id).autoSyncMinutes, 0)
  const created = await app.request('/api/pages', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: process.env.PUBLIC_ORIGIN, cookie },
    body: JSON.stringify({ title: 'Nota enviada pelo cliente Node', tags: [], content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'PC para Android real' }] }] } })
  })
  assert.equal(created.status, 201)
  const first = await runClientSync(status.user.id)
  assert.equal(first.ok, true)
  assert.ok(first.pushed >= 1)
  assert.ok(listPages(status.user.id).some(p => p.id === 'note-1234'))
  const second = await runClientSync(status.user.id)
  assert.equal(second.ok, true)
  console.log('Real Node client exchanged notes with Android relay; manual mode verified.')
} finally {
  closeDb()
  rmSync(dataDir, { recursive: true, force: true })
}
