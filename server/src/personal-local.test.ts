import { test } from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { serve } from '@hono/node-server'
import { request as httpRequest } from 'node:http'
import { fileURLToPath } from 'node:url'
import { migrate, migrations } from './persistence/migrations/index.js'
import { resolveLocalProfile } from './modules/auth/local-profile.js'

test('PERSONAL_LOCAL rejects LAN/wildcard/DNS binds before opening a database', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  for (const host of ['0.0.0.0', '::', '192.168.1.2', 'localhost', 'evil.test']) {
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', '-e', "import('./server/src/config.ts')"],
      {
        cwd: root,
        env: { ...process.env, CATSTUDY_MODE: 'PERSONAL_LOCAL', HOST: host },
        encoding: 'utf8',
        windowsHide: true
      }
    )
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /PERSONAL_LOCAL requires HOST/)
  }
})

test('Local profile preserves V6/V7 owner, content and credentials; new profile is idempotent', () => {
  for (const version of [0, 6, 7]) {
    const db = new Database(':memory:')
    try {
      db.pragma('foreign_keys = ON')
      if (version) {
        migrate(db, migrations.slice(0, version))
        db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(
          'owner',
          'original',
          'unchanged-hash',
          'date'
        )
        db.prepare('INSERT INTO pages VALUES(?,?,?,?,?,?,?,?,?,?)').run(
          'note',
          'owner',
          null,
          'Original',
          '{"type":"doc"}',
          'Private',
          '[]',
          0,
          'date',
          'date'
        )
      }
      migrate(db)
      const before = db.prepare('SELECT * FROM pages').all()
      let seeds = 0
      const profile = resolveLocalProfile(db, '', () => {
        seeds++
      })
      assert.deepEqual(
        resolveLocalProfile(db, '', () => {
          seeds++
        }),
        profile
      )
      assert.equal(seeds, version ? 0 : 1)
      if (version) {
        assert.equal(profile.id, 'owner')
        assert.equal(
          (db.prepare('SELECT password_hash FROM users').get() as any).password_hash,
          'unchanged-hash'
        )
      }
      assert.deepEqual(db.prepare('SELECT * FROM pages').all(), before)
      assert.deepEqual(db.pragma('foreign_key_check'), [])
      db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other', 'other', 'hash', 'date')
      assert.throws(() => resolveLocalProfile(db, '', () => {}), /Multiple owners/)
      assert.throws(() => resolveLocalProfile(db, 'missing', () => {}), /existing owner/)
      assert.equal(resolveLocalProfile(db, profile.id, () => {}).id, profile.id)
    } finally {
      db.close()
    }
  }
})

test('PERSONAL_LOCAL: real socket, no login, OFF, Host/Origin/LAN/rebinding and session rejection', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-personal-test-'))
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'PERSONAL_LOCAL'
  process.env.HOST = '127.0.0.1'
  process.env.PORT = '18787'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const { localPolicy, isLoopback } = await import('./http/local-security.js')
  const app = createApp()
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 })
  await new Promise<void>((resolve) =>
    server.listening ? resolve() : server.once('listening', resolve)
  )
  try {
    const base = 'http://127.0.0.1:18787'
    const env = { incoming: { socket: { remoteAddress: '127.0.0.1' } } }
    const request = (path: string, options: RequestInit = {}, peer = env) =>
      app.request(
        base + path,
        { ...options, headers: { host: '127.0.0.1:18787', ...options.headers } },
        peer
      )
    const status = await (await request('/api/auth/status')).json()
    assert.equal(status.mode, 'PERSONAL_LOCAL')
    assert.equal(status.setupNeeded, false)
    assert.ok(status.user.id)
    assert.equal((await request('/api/pages')).status, 200)
    assert.equal((await request('/api/ai/settings')).status, 200)
    assert.equal((await (await request('/api/ai/settings')).json()).settings.mode, 'OFF')
    assert.equal((await request('/api/ai/models')).status, 409)
    // Cat Chat shares the internal local owner, without a session or Study-history coupling.
    assert.equal((await (await request('/api/chat/settings')).json()).settings.mode, 'OFF')
    const chatSettings = await request('/api/chat/settings', {
      method: 'PUT', headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'OFF', persistenceEnabled: true })
    })
    assert.equal(chatSettings.status, 200)
    const chatCreated = await request('/api/chat/conversations', {
      method: 'POST', headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Local chat', storage: 'persistent' })
    })
    assert.equal(chatCreated.status, 201)
    const chatId = (await chatCreated.json()).conversation.id
    const savedMessage = await request(`/api/chat/conversations/${chatId}/messages`, {
      method: 'POST', headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Local message' })
    })
    assert.equal(savedMessage.status, 201)
    assert.equal((await (await request(`/api/chat/conversations/${chatId}/messages`)).json()).total, 1)
    assert.equal((await (await request('/api/chat/export')).json()).conversations.length, 1)
    assert.equal(chatCreated.headers.get('set-cookie'), null)
    for (const path of ['/api/auth/setup', '/api/auth/login', '/api/auth/logout']) {
      const response = await request(path, { method: 'POST', headers: { origin: base } })
      assert.equal(response.status, 409)
      assert.equal(response.headers.get('set-cookie'), null)
    }
    assert.equal((db.prepare('SELECT COUNT(*) n FROM sessions').get() as any).n, 0)
    for (const path of ['/api/auth/status', '/api/pages', '/']) {
      assert.equal(
        (await request(path, {}, { incoming: { socket: { remoteAddress: '192.168.1.20' } } }))
          .status,
        403
      )
      assert.equal((await request(path, { headers: { host: 'evil.test:18787' } })).status, 403)
      assert.equal((await request(path, { headers: { origin: 'https://evil.test' } })).status, 403)
      assert.equal(
        (await request(path, { headers: { 'x-forwarded-for': '127.0.0.1' } })).status,
        403
      )
      assert.equal(
        (await request(path, { headers: { 'sec-fetch-site': 'cross-site' } })).status,
        403
      )
    }
    assert.equal(
      (await app.request(base + '/api/pages', { headers: { host: '127.0.0.1:18787' } })).status,
      403
    )
    assert.equal((await request('/api/pages', { method: 'POST' })).status, 403)
    const created = await request('/api/pages', {
      method: 'POST',
      headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Local mutation' })
    })
    assert.equal(created.status, 201)
    const localPage = (await created.json()).page
    const backup = await request('/api/backup')
    assert.equal(backup.status, 200)
    assert.ok((await backup.text()).includes('Local mutation'))
    assert.equal(
      (await request(`/api/pages/${localPage.id}`, { method: 'DELETE', headers: { origin: base } }))
        .status,
      200
    )
    const policy = localPolicy(18787, 'http://localhost:5173')
    assert.throws(() => localPolicy(18787, 'http://evil.test'))
    assert.throws(() => localPolicy(18787, 'http://192.168.1.1'))
    assert.equal(isLoopback('::ffff:127.0.0.1'), true)
    for (const host of [
      'localhost.evil.test:18787',
      '2130706433:18787',
      '127.0.0.1.evil.test:18787'
    ])
      assert.equal(
        policy({
          peer: '127.0.0.1',
          host,
          url: `http://${host}/`,
          method: 'GET',
          forwarded: false
        }),
        false
      )
    // Actual HTTP adapter supplies the socket. An unexpected bound-port Host fails closed.
    await new Promise<void>((resolve) =>
      server.listening ? resolve() : server.once('listening', resolve)
    )
    const address = server.address() as { port: number }
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/api/health`)).status, 403)
    // Same real socket with explicitly approved Host exercises adapter integration.
    const realStatus = await new Promise<number | undefined>((resolve, reject) => {
      httpRequest(
        `http://127.0.0.1:${address.port}/api/auth/status`,
        {
          headers: { host: '127.0.0.1:18787' }
        },
        (response) => {
          response.resume()
          resolve(response.statusCode)
        }
      )
        .on('error', reject)
        .end()
    })
    assert.equal(realStatus, 200)
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other', 'other', 'hash', 'date')
    db.prepare('INSERT INTO pages VALUES(?,?,?,?,?,?,?,?,?,?)').run(
      'secret',
      'other',
      null,
      'Secret',
      '{"type":"doc"}',
      'Private',
      '[]',
      0,
      'date',
      'date'
    )
    assert.equal((await request('/api/pages/secret')).status, 404)
    assert.equal(
      JSON.stringify(await (await request('/api/pages')).json()).includes('Secret'),
      false
    )
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    )
    db.close()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-personal-test-'))
    rmSync(directory, { recursive: true, force: true })
  }
})

test('Verified backup copies WAL contents and uploads with matching hashes, without migrating source', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-backup-test-'))
  let backup = ''
  const db = new Database(join(directory, 'study-hub.sqlite'))
  try {
    db.pragma('journal_mode = WAL')
    migrate(db, migrations.slice(0, 6))
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('owner', 'owner', 'hash', 'date')
    mkdirSync(join(directory, 'uploads'))
    writeFileSync(join(directory, 'uploads', 'fixture.txt'), 'upload fixture')
    const output = execFileSync(process.execPath, ['scripts/backup-local.mjs'], {
      cwd: root,
      env: { ...process.env, DATA_DIR: directory },
      encoding: 'utf8',
      windowsHide: true
    })
    backup = output.match(/Verified backup: (.+) \(1 uploads\)/)![1]
    const manifest = JSON.parse(readFileSync(join(backup, 'manifest.json'), 'utf8'))
    const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')
    assert.equal(hash(join(backup, 'study-hub.sqlite')), manifest.database.sha256)
    assert.equal(hash(join(backup, 'uploads', 'fixture.txt')), manifest.uploads[0].sha256)
    const copy = new Database(join(backup, 'study-hub.sqlite'), { readonly: true })
    try {
      assert.equal(copy.pragma('integrity_check', { simple: true }), 'ok')
      assert.equal((copy.prepare('SELECT COUNT(*) n FROM users').get() as any).n, 1)
      assert.equal((copy.prepare('SELECT MAX(version) n FROM schema_migrations').get() as any).n, 6)
    } finally {
      copy.close()
    }
  } finally {
    db.close()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-backup-test-'))
    rmSync(directory, { recursive: true, force: true })
    if (backup) {
      assert.ok(resolve(backup).startsWith(resolve(root) + sep + 'data-backup-'))
      rmSync(backup, { recursive: true, force: true })
    }
  }
})
