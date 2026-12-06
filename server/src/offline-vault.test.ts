import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, readFileSync, readdirSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

test('offline vault protects database, history, FTS, workspace and restart without network', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cathub-offline-vault-'))
  process.env.DATA_DIR = root
  process.env.UPLOAD_DIR = join(root, 'uploads')
  process.env.CATSTUDY_MODE = 'PERSONAL_LOCAL'
  process.env.CATSTUDY_LOCAL_OWNER_ID = ' '
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  const { createApp } = await import('./app.js')
  const { db, closeDb, unlockOfflineVault } = await import('./persistence/connection.js')
  const { offlineVault, OfflineVault } = await import('./persistence/vault-crypto.js')
  const app = createApp()
  let backupDirectory = ''
  const projectRoot = fileURLToPath(new URL('../../', import.meta.url))
  const env = { incoming: { socket: { remoteAddress: '127.0.0.1' } } }
  const request = (path: string, body?: unknown) => app.request(`http://localhost:5173/api${path}`, {
    method: body === undefined ? 'GET' : 'POST', headers: { host: 'localhost:5173', origin: 'http://localhost:5173', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  }, env)
  try {
    const secret = 'CONFIDENTIAL-NOTE-UNIQUE-96395'
    const note = (await (await request('/pages', { title: secret, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: secret }] }] } })).json()).page
    const { workspaceStoreFor } = await import('./modules/local-workspace/routes.js')
    const owner = (db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string }).id
    const store = workspaceStoreFor(owner)
    await store.transaction(() => store.write('private.json', { secret }))
    const enable = await request('/local-vault/enable', { password: 'offline-password-123456' })
    assert.equal(enable.status, 200, await enable.clone().text())
    const { recoveryKey } = await enable.json()
    assert.match(recoveryKey, /^[a-f0-9]{64}$/)
    assert.equal(existsSync(join(root, 'study-hub.sqlite')), false)
    assert.equal(existsSync(join(root, 'study-hub.sqlite-wal')), false)
    assert.equal((await request(`/pages/${note.id}`)).status, 200)
    assert.equal(store.read<{ secret: string }>('private.json', { secret: '' }).secret, secret)
    const scan = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const file = join(dir, entry.name)
        if (entry.isDirectory()) scan(file)
        else assert.equal(readFileSync(file).includes(Buffer.from(secret)), false, file)
      }
    }
    scan(root)
    const update = app.request(`http://localhost:5173/api/pages/${note.id}`, { method: 'PATCH', headers: { host: 'localhost:5173', origin: 'http://localhost:5173', 'content-type': 'application/json' }, body: JSON.stringify({ title: secret + '-updated' }) }, env)
    assert.equal((await update).status, 200)
    // Transaction rollback must not save half of a change.
    assert.throws(() => db.transaction(() => { db.prepare('UPDATE pages SET title=? WHERE id=?').run('rollback', note.id); throw Error('abort') })())
    assert.equal((db.prepare('SELECT title FROM pages WHERE id=?').get(note.id) as any).title, secret + '-updated')
    assert.equal((await request('/local-vault/lock', {})).status, 200)
    assert.equal((await request('/pages')).status, 423)
    const fresh = new OfflineVault(root)
    assert.equal(fresh.locked, true)
    assert.throws(() => fresh.unlock('wrong-password'))
    fresh.unlock(recoveryKey, true)
    const bytes = fresh.readDatabase()
    assert.ok(bytes.length > 0)
    bytes.fill(0); fresh.lock()
    assert.equal((await request('/local-vault/unlock', { secret: 'wrong-password' })).status, 401)
    assert.equal((await request('/local-vault/unlock', { secret: 'offline-password-123456' })).status, 200)
    assert.equal((await (await request(`/pages/${note.id}`)).json()).page.title, secret + '-updated')
    await store.transaction(() => store.write('private.json', { secret: secret + '-later' }))
    closeDb()
    assert.equal(offlineVault.locked, true)
    unlockOfflineVault(recoveryKey, true)
    assert.equal(store.read<{ secret: string }>('private.json', { secret: '' }).secret, secret + '-later')
    assert.equal((await request('/pages')).status, 200)
    const backup = await (await request('/backup')).json()
    assert.equal(backup.format, 'cathub-offline-encrypted')
    assert.equal(JSON.stringify(backup).includes(secret), false)
    const decoded = offlineVault.importValue(backup) as { uploads: unknown[]; pages: unknown[] }
    assert.deepEqual(decoded.uploads, [])
    assert.ok(decoded.pages.length)
    const tampered = structuredClone(backup)
    const ciphertext = Buffer.from(tampered.data, 'base64')
    ciphertext[ciphertext.length - 1] ^= 1
    tampered.data = ciphertext.toString('base64')
    assert.throws(() => offlineVault.importValue(tampered), /corrompido/)
    const rotate = await request('/local-vault/password', { secret: recoveryKey, recovery: true, password: 'new-offline-password-123456' })
    assert.equal(rotate.status, 200)
    const rotated = await rotate.json()
    assert.notEqual(rotated.recoveryKey, recoveryKey)
    closeDb()
    assert.throws(() => unlockOfflineVault('offline-password-123456'))
    assert.throws(() => unlockOfflineVault(recoveryKey, true))
    unlockOfflineVault('new-offline-password-123456')
    const originalVault = readFileSync(join(root, 'study-hub.sqlite.vault'))
    assert.equal(originalVault.includes(Buffer.from(secret)), false)
    const headerLength = originalVault.readUInt32BE(8)
    const modifiedHeader = JSON.parse(originalVault.subarray(12, 12 + headerLength).toString())
    modifiedHeader.migrationPending = true
    const header = Buffer.from(JSON.stringify(modifiedHeader)), prefix = Buffer.from(originalVault.subarray(0, 12))
    prefix.writeUInt32BE(header.length, 8)
    const tamperedRoot = join(root, 'tampered-header')
    mkdirSync(tamperedRoot)
    writeFileSync(join(tamperedRoot, 'study-hub.sqlite.vault'), Buffer.concat([prefix, header, originalVault.subarray(12 + headerLength)]))
    const tamperedVault = new OfflineVault(tamperedRoot)
    tamperedVault.unlock('new-offline-password-123456')
    assert.throws(() => tamperedVault.readDatabase(), /corrompido/)
    tamperedVault.lock()
    // An old portable backup remains usable with its original credentials.
    const independent = new OfflineVault()
    assert.ok((independent.importValue(backup, 'offline-password-123456') as any).pages.length)
    assert.ok((independent.importValue(backup, recoveryKey, true) as any).pages.length)
    scan(root)
    closeDb()
    const output = execFileSync(process.execPath, ['scripts/backup-local.mjs'], { cwd: projectRoot, env: { ...process.env, DATA_DIR: root }, encoding: 'utf8', windowsHide: true })
    backupDirectory = output.match(/Verified encrypted backup: (.+) \(gallery excluded\)/)![1]
    const manifest = JSON.parse(readFileSync(join(backupDirectory, 'manifest.json'), 'utf8'))
    assert.equal(manifest.encrypted, true)
    assert.deepEqual(manifest.uploads, [])
    assert.equal(existsSync(join(backupDirectory, 'uploads')), false)
    const restored = new OfflineVault(backupDirectory)
    restored.unlock(rotated.recoveryKey, true)
    const restoredDatabase = restored.readDatabase()
    assert.ok(restoredDatabase.includes(Buffer.from(secret)))
    restoredDatabase.fill(0); restored.lock()
  } finally {
    closeDb()
    assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep + 'cathub-offline-vault-'))
    rmSync(root, { recursive: true, force: true })
    if (backupDirectory) {
      assert.ok(resolve(backupDirectory).startsWith(resolve(projectRoot) + sep + 'data-backup-'))
      rmSync(backupDirectory, { recursive: true, force: true })
    }
  }
})
