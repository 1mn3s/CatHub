import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join, resolve, sep } from 'node:path'

test('two encrypted devices use exactly the same password, reject downgrade and verify independent backups', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cathub-vault-sync-'))
  const processes: Array<ReturnType<typeof spawn>> = []
  const start = async (name: string, mode: string) => {
    const directory = join(root, name)
    mkdirSync(directory)
    const socket = createServer().listen(0, '127.0.0.1')
    await once(socket, 'listening')
    const port = (socket.address() as { port: number }).port
    await new Promise<void>(resolve => socket.close(() => resolve()))
    const base = `http://127.0.0.1:${port}`
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      cwd: resolve(import.meta.dirname, '..'), windowsHide: true,
      env: { ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'), CATSTUDY_MODE: mode, CATHUB_ENABLE_LEGACY_SYNC: '1', CATSTUDY_LOCAL_OWNER_ID: ' ', HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base, CATSTUDY_SYNC_PASSWORD: '' },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    processes.push(child)
    let logs = '', cookie = ''
    child.stdout?.on('data', data => { logs += data })
    child.stderr?.on('data', data => { logs += data })
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw Error(logs)
      try { if ((await fetch(base + '/api/health')).ok) break } catch {}
      await new Promise(resolve => setTimeout(resolve, 80))
    }
    const request = async (path: string, method = 'GET', body?: unknown, token?: string) => {
      const response = await fetch(base + '/api' + path, { method, headers: { origin: base, 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
      const setCookie = response.headers.get('set-cookie')
      if (setCookie) cookie = setCookie.split(';')[0]
      return response
    }
    return { directory, base, child, request }
  }
  try {
    const [relay, a, b] = await Promise.all([start('relay', 'AUTHENTICATED'), start('device-a', 'PERSONAL_LOCAL'), start('device-b', 'PERSONAL_LOCAL')])
    const password = '  mesma-senha-mestra-2026  '
    assert.equal((await relay.request('/auth/setup', 'POST', { username: 'vault-relay', password: 'account-password-123456' })).status, 201)
    assert.equal((await relay.request('/sync/config', 'PUT', { role: 'server', password })).status, 200)
    const legacy = await (await relay.request('/sync/handshake', 'POST', { password, deviceId: 'legacy', mode: 'e2e' })).json()
    assert.ok(legacy.token)
    assert.equal((await a.request('/sync/config', 'PUT', { role: 'client', serverUrl: relay.base, password, e2eEnabled: false })).status, 200)
    const folder = (await (await a.request('/pages', 'POST', { title: 'Pasta protegida' })).json()).page
    const secret = 'SECRET-SYNC-CONTENT-90210'
    const note = (await (await a.request('/pages', 'POST', { title: 'Nota principal', parentId: folder.id, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: secret }] }] } })).json()).page
    await a.request(`/pages/${folder.id}/password`, 'POST', { password })
    assert.equal((await a.request('/local-vault/enable', 'POST', { password: 'different-master-password-1234' })).status, 409)
    assert.equal((await a.request('/local-vault/enable', 'POST', { password })).status, 200)
    const config = await (await a.request('/sync/status')).json()
    assert.equal(config.e2eEnabled, true)
    assert.equal(config.sameMasterPasswordRequired, true)
    assert.equal((await a.request('/sync/config', 'PUT', { role: 'client', password: password.trim() })).status, 409)
    const sent = await a.request('/sync/now', 'POST')
    assert.equal(sent.status, 200, await sent.clone().text())
    assert.equal((await sent.json()).mode, 'e2e')
    // Tokens issued before the policy cannot fetch a downgraded transfer.
    assert.equal((await relay.request('/sync/pull', 'POST', {}, legacy.token)).status, 409)
    assert.equal((await relay.request('/sync/handshake', 'POST', { password, deviceId: 'old-app', mode: 'standard' })).status, 409)
    assert.equal((await relay.request('/sync/config', 'PUT', { role: 'server', password: 'new-password-that-would-break-data' })).status, 409)
    assert.equal((await b.request('/sync/config', 'PUT', { role: 'client', serverUrl: relay.base, password, e2eEnabled: true })).status, 200)
    assert.equal((await b.request('/sync/now', 'POST')).status, 409)
    assert.equal((await (await b.request('/pages')).json()).pages.length, 0)
    assert.equal((await b.request('/local-vault/enable', 'POST', { password })).status, 200)
    const received = await b.request('/sync/now', 'POST')
    assert.equal(received.status, 200, await received.clone().text())
    // Folder protection is transferred unchanged as well.
    assert.equal((await b.request(`/pages/${note.id}`)).status, 423)
    assert.equal((await b.request(`/pages/${folder.id}/unlock`, 'POST', { password })).status, 200)
    assert.equal((await (await b.request(`/pages/${note.id}`)).json()).page.plainText, secret)
    assert.equal((await b.request('/local-vault/password', 'POST', { secret: password, password: 'uncoordinated-new-password-123' })).status, 409)
    const destination = join(root, 'external-backup')
    await b.request('/backup/mirror', 'PUT', { targetDir: destination, enabled: true, includeNotesMd: false, includeFlashcardsMd: false, includeJsonBackup: true, autoMinutes: 0, keepBackups: 3 })
    await b.request(`/pages/${folder.id}/lock-session`, 'POST')
    const backupRun = await b.request('/backup/mirror/run', 'POST')
    assert.equal(backupRun.status, 200, await backupRun.clone().text())
    const backupResult = await backupRun.json()
    assert.equal(backupResult.safety.sameVolume, true)
    assert.ok(backupResult.safety.lastVerifiedAt)
    const filename = backupResult.stats.backupFile
    assert.ok(filename)
    const verified = await b.request('/backup/mirror/verify', 'POST', { filename })
    assert.equal(verified.status, 200)
    assert.equal((await verified.json()).pages, 2)
    // The other device can verify this backup using the same master password,
    // even though its randomly generated local encryption key is different.
    await a.request('/backup/mirror', 'PUT', { targetDir: destination, enabled: false })
    assert.equal((await a.request('/backup/mirror/verify', 'POST', { filename })).status, 401)
    assert.equal((await a.request('/backup/mirror/verify', 'POST', { filename, password })).status, 200)
    const path = join(destination, 'backups', filename)
    const original = readFileSync(path)
    writeFileSync(path, Buffer.concat([original, Buffer.from('corrupt')]))
    assert.equal((await b.request('/backup/mirror/verify', 'POST', { filename })).status, 409)
    assert.equal((await b.request('/backup/mirror/restore', 'POST', { filename })).status, 409)
    writeFileSync(path, original)
    const scan = (directory: string) => {
      for (const file of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, file.name)
        if (file.isDirectory()) scan(path)
        else assert.equal(readFileSync(path).includes(Buffer.from(secret)), false, path)
      }
    }
    scan(a.directory); scan(b.directory)
    const exited = once(relay.child, 'exit'); relay.child.kill(); await exited
    assert.equal((await b.request('/local-vault/lock', 'POST', {})).status, 200)
    assert.equal((await b.request('/local-vault/unlock', 'POST', { secret: password })).status, 200)
    assert.equal((await b.request(`/pages/${folder.id}/unlock`, 'POST', { password })).status, 200)
    assert.equal((await (await b.request(`/pages/${note.id}`)).json()).page.plainText, secret)
  } finally {
    for (const child of processes) if (child.exitCode === null && child.signalCode === null) { const exited = once(child, 'exit'); child.kill(); await exited }
    assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep + 'cathub-vault-sync-'))
    rmSync(root, { recursive: true, force: true })
  }
})
