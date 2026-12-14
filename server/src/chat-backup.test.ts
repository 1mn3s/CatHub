import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import Database from 'better-sqlite3'
import { ChatRepository } from './modules/chat/repository.js'
import { validateChatBackup } from './modules/chat/backup.js'

test('RC1 chat recovery: additive atomic import, limits, isolation, persistence and V6 compatibility', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cat-rc1-backup-'))
  process.env.DATA_DIR = directory; process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const { createSession } = await import('./modules/auth/repository.js')
  const app = createApp(), repo = new ChatRepository(db)
  let cookie = ''
  const request = (path: string, method = 'GET', value?: unknown, auth = cookie, origin = 'http://localhost:5173') =>
    app.request('/api' + path, { method, headers: { cookie: auth, ...(origin ? { origin } : {}), 'content-type': 'application/json' },
      ...(value === undefined ? {} : { body: JSON.stringify(value) }) })
  let backup: any, sourceId = ''
  try {
    const setup = await request('/auth/setup', 'POST', { username: 'rc1-backup', password: 'fixture-password-12345' }, '')
    cookie = setup.headers.get('set-cookie')!.split(';')[0]
    const owner = (db.prepare('SELECT id FROM users WHERE username=?').get('rc1-backup') as { id: string }).id
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('restore-owner', 'restore-target', 'hash', 'date')
    const targetCookie = `lmsh_session=${createSession('restore-owner')}`
    const configure = { mode: 'OFF', endpoint: '', model: '', consent: false, persistenceEnabled: true }
    await request('/chat/settings', 'PUT', configure)
    const source = repo.create(owner, 'Original 🐈', 'fixture:tiny', 'persistent'); sourceId = source.id
    for (let i = 1; i <= 125; i++) repo.append(owner, source.id, i % 2 ? 'user' : 'assistant', `Message ${i}`, i % 2 ? '' : 'fixture:tiny')
    repo.update(owner, source.id, { archived: true })
    await request('/chat/conversations', 'POST', { title: 'Not exported', model: '', storage: 'temporary' })
    backup = await (await request('/chat/export')).json()
    await t.test('export excludes temporary/settings; explicit persistence, auth and Origin required', async () => {
      assert.equal(backup.version, 1); assert.equal(backup.conversations.length, 1)
      assert.equal(backup.conversations[0].messages.length, 125)
      assert.equal(backup.settings, undefined)
      assert.equal((await request('/chat/import', 'POST', backup, '')).status, 401)
      assert.equal((await request('/chat/import', 'POST', backup, targetCookie, '')).status, 403)
      assert.equal((await request('/chat/import', 'POST', backup, targetCookie)).status, 409)
      await request('/chat/settings', 'PUT', configure, targetCookie)
      assert.equal((await app.request('/api/chat/import', { method: 'POST', headers: {
        cookie: targetCookie, origin: 'http://localhost:5173', 'content-type': 'application/json',
        'content-length': String(64 * 1024 * 1024 + 1) }, body: '{}' })).status, 413)
    })
    let restoredId = ''
    await t.test('roundtrip remaps IDs, preserves order/models/timestamps, owner and existing content', async () => {
      const response = await request('/chat/import', 'POST', backup, targetCookie)
      assert.equal(response.status, 200)
      const result = await response.json()
      assert.equal(result.importedMessages, 125); restoredId = result.mapping[0].id
      assert.notEqual(restoredId, source.id)
      const restored = repo.get('restore-owner', restoredId), original = repo.get(owner, source.id)
      assert.equal(restored.owner, 'restore-owner')
      assert.deepEqual({ ...restored.conversation, id: source.id }, original.conversation)
      assert.deepEqual(restored.messages.map(({ id, conversationId, ...rest }) => rest), original.messages.map(({ id, conversationId, ...rest }) => rest))
      assert.ok(restored.messages.every((m) => m.conversationId === restoredId && !original.messages.some((old) => old.id === m.id)))
      assert.throws(() => repo.get(owner, restoredId), /not found/)
      assert.equal(repo.get(owner, sourceId).messages.length, 125)
      assert.equal(repo.settings('restore-owner').mode, 'OFF')
      const reopened = new Database(db.name)
      try { assert.equal(new ChatRepository(reopened).get('restore-owner', restoredId).messages.at(-1)?.content, 'Message 125') }
      finally { reopened.close() }
      const single = await (await request(`/chat/conversations/${sourceId}/export?format=json`)).json()
      assert.equal((await request('/chat/import', 'POST', single, targetCookie)).status, 200)
      assert.equal(repo.list('restore-owner', { q: '', archived: 'all', offset: 0, limit: 50 }).total, 2)
    })
    await t.test('invalid schemas, duplicate IDs, references, model URLs, positions and bounds leave no rows', async () => {
      const before = db.prepare('SELECT COUNT(*) n FROM chat_conversations').get()
      for (const mutate of [
        (b: any) => { b.version = 999 }, (b: any) => { b.settings = { consent: true } },
        (b: any) => { b.conversations.push(b.conversations[0]) },
        (b: any) => { b.conversations[0].user_id = owner },
        (b: any) => { b.conversations[0].model = 'https://evil.test/model' },
        (b: any) => { b.conversations[0].messages[1].id = b.conversations[0].messages[0].id },
        (b: any) => { b.conversations[0].messages[0].conversationId = randomUUID() },
        (b: any) => { b.conversations[0].messages[0].position = 0 },
        (b: any) => { b.conversations[0].messages[0].role = 'system' },
        (b: any) => { b.conversations[0].messages[0].content = 'x'.repeat(4001) },
        (b: any) => { b.conversations[0].updatedAt = 'bad' }
      ]) {
        const input = structuredClone(backup); mutate(input)
        assert.equal((await request('/chat/import', 'POST', input, targetCookie)).status, 400)
        assert.deepEqual(db.prepare('SELECT COUNT(*) n FROM chat_conversations').get(), before)
      }
      const tooMany = structuredClone(backup); tooMany.conversations = Array(1001).fill(backup.conversations[0])
      assert.throws(() => validateChatBackup(tooMany))
      const tooManyMessages = structuredClone(backup); tooManyMessages.conversations[0].messages = Array(1001).fill(backup.conversations[0].messages[0])
      assert.throws(() => validateChatBackup(tooManyMessages))
    })
    await t.test('SQLite insertion failure rolls back all conversations and messages', async () => {
      const before = db.prepare('SELECT COUNT(*) n FROM chat_conversations').get()
      db.exec(`CREATE TRIGGER fixture_import_abort BEFORE INSERT ON chat_messages BEGIN SELECT RAISE(ABORT,'fixture failure'); END`)
      assert.throws(() => repo.importPersistent('restore-owner', validateChatBackup(backup)))
      db.exec('DROP TRIGGER fixture_import_abort')
      assert.deepEqual(db.prepare('SELECT COUNT(*) n FROM chat_conversations').get(), before)
      assert.deepEqual(db.pragma('foreign_key_check'), [])
      assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
    })
    await t.test('existing owner capacity prevents imports that could not be exported again', async () => {
      db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('full-owner', 'full-target', 'hash', 'date')
      db.transaction(() => { for (let i = 0; i < 1000; i++) repo.create('full-owner', `Capacity ${i}`, '', 'persistent') })()
      assert.throws(() => repo.importPersistent('full-owner', validateChatBackup(backup)), /capacidade/)
      assert.equal((db.prepare('SELECT COUNT(*) n FROM chat_conversations WHERE user_id=?').get('full-owner') as { n: number }).n, 1000)
    })
    await t.test('conversation and message pagination has no gaps and respects owners', async () => {
      for (let i = 0; i < 55; i++) repo.create(owner, `Page ${i}`, '', 'persistent')
      const seen = new Set<string>()
      for (const offset of [0, 50]) {
        const page = await (await request(`/chat/conversations?archived=all&limit=50&offset=${offset}`)).json()
        assert.equal(page.total, 57)
        for (const c of page.conversations) { assert.ok(!seen.has(c.id)); seen.add(c.id) }
      }
      assert.equal(seen.size, 57)
      const first = await (await request(`/chat/conversations/${sourceId}/messages?limit=100&offset=0`)).json()
      const rest = await (await request(`/chat/conversations/${sourceId}/messages?limit=100&offset=100`)).json()
      assert.deepEqual([...first.messages, ...rest.messages].map((m: any) => m.position), Array.from({ length: 125 }, (_, i) => i + 1))
      assert.equal((await request(`/chat/conversations/${sourceId}/messages`, 'GET', undefined, targetCookie)).status, 404)
    })
    await t.test('V6 remains independent and missing uploads no longer silently disappear from export', async () => {
      const study = await (await request('/backup')).json()
      assert.equal(study.version, 7); assert.equal(study.format, 'lm-study-hub-backup')
      assert.equal(study.conversations, undefined)
      const before = repo.get(owner, sourceId)
      assert.equal((await request('/backup/import', 'POST', study)).status, 200)
      assert.deepEqual(repo.get(owner, sourceId), before)
      const missing = randomUUID()
      db.prepare('INSERT INTO uploads VALUES(?,?,?,?,?,?,?)').run(missing, owner, 'missing.png', `${missing}.png`, 'image/png', 100, new Date().toISOString())
      assert.equal((await request('/backup')).status, 409)
      db.prepare('DELETE FROM uploads WHERE id=?').run(missing)
    })
  } finally {
    db.close()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-rc1-backup-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
