import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { migrate, migrations } from './persistence/migrations/index.js'
import { ChatRepository } from './modules/chat/repository.js'
import { ChatService } from './modules/chat/service.js'

test('008 preserves every previous table/schema/row and applies atomically to existing and new databases', () => {
  for (const existing of [true, false]) {
    const db = new Database(':memory:')
    try {
      db.pragma('foreign_keys=ON')
      if (existing) {
        migrate(db, migrations.slice(0, 7))
        db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('owner', 'before-chat', 'hash', 'date')
        db.prepare('INSERT INTO pages VALUES(?,?,?,?,?,?,?,?,?,?)')
          .run('note', 'owner', null, 'private', '{"type":"doc"}', 'PRIVATE_NOTE', '[]', 0, 'date', 'date')
        db.prepare('INSERT INTO ai_history VALUES(?,?,?,?,?,?)').run('old', 'owner', 'old prompt', 'old answer', 'old-model', 'date')
      }
      const schema = db.prepare(`SELECT name,sql FROM sqlite_master WHERE type IN ('table','index')
        AND name NOT LIKE 'sqlite_%' AND name!='schema_migrations' ORDER BY name`).all() as { name: string; sql: string }[]
      const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type='table'
        AND name NOT LIKE 'sqlite_%' AND name!='schema_migrations' ORDER BY name`).all() as { name: string }[]
      const snapshot = tables.map(({ name }) => ({ name, rows: db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all() }))
      migrate(db); migrate(db)
      for (const row of schema) assert.deepEqual(db.prepare('SELECT name,sql FROM sqlite_master WHERE name=?').get(row.name), row)
      for (const { name, rows } of snapshot) assert.deepEqual(db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all(), rows)
      assert.deepEqual(db.prepare('SELECT version,name FROM schema_migrations ORDER BY version').all(),
        migrations.map(({ version, name }) => ({ version, name })))
      assert.deepEqual(db.pragma('foreign_key_check'), [])
      assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
      assert.equal((db.prepare('SELECT COUNT(*) n FROM chat_conversations').get() as { n: number }).n, 0)
    } finally { db.close() }
  }
})

test('persistent chat survives SQLite close/reopen and a fresh process; temporary content never reaches SQLite', () => {
  const directory = mkdtempSync(join(tmpdir(), 'cat-chat-restart-'))
  const path = join(directory, 'test.sqlite')
  let db = new Database(path)
  try {
    db.pragma('foreign_keys=ON'); migrate(db)
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u', 'restart', 'hash', 'date')
    const repo = new ChatRepository(db)
    repo.configure('u', { mode: 'LOCAL_SERVER', endpoint: 'http://127.0.0.1:11434', model: 'local:model', consent: true, persistenceEnabled: true })
    const persistent = repo.create('u', 'Saved', 'local:model', 'persistent')
    const temp = repo.create('u', 'Ephemeral', '', 'temporary')
    repo.append('u', persistent.id, 'user', 'Stored question')
    repo.append('u', temp.id, 'user', 'TEMPORARY_SECRET')
    assert.equal((db.prepare('SELECT COUNT(*) n FROM chat_messages').get() as { n: number }).n, 1)
    db.close(); db = new Database(path); db.pragma('foreign_keys=ON'); migrate(db)
    const restarted = new ChatRepository(db)
    assert.equal(restarted.get('u', persistent.id).messages[0].content, 'Stored question')
    assert.equal(restarted.settings('u').persistenceEnabled, true)
    assert.throws(() => restarted.get('u', temp.id), /not found/)
    assert.equal((db.prepare('SELECT COUNT(*) n FROM ai_history').get() as { n: number }).n, 0)
    const output = execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
      import Database from 'better-sqlite3';
      import { ChatRepository } from './server/src/modules/chat/repository.ts';
      const db = new Database(process.argv[1], { readonly: true });
      const repo = new ChatRepository(db);
      process.stdout.write(JSON.stringify({ messages: repo.get('u', process.argv[2]).messages, settings: repo.settings('u') }));
      db.close();
    `, path, persistent.id], { cwd: fileURLToPath(new URL('../../', import.meta.url)),
      encoding: 'utf8', windowsHide: true })
    assert.equal(JSON.parse(output).messages[0].content, 'Stored question')
    assert.equal(JSON.parse(output).settings.consent, true)
    assert.equal(JSON.parse(output).settings.mode, 'LOCAL_SERVER')
  } finally {
    db.close()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-chat-restart-'))
    rmSync(directory, { recursive: true, force: true })
  }
})

test('temporary storage has an owner limit and expires after one idle hour', () => {
  const db = new Database(':memory:'); migrate(db)
  const repo = new ChatRepository(db)
  const original = Date.now
  try {
    const start = original(); Date.now = () => start
    const first = repo.create('u', 'Temporary', '', 'temporary')
    for (let i = 1; i < 20; i++) repo.create('u', 'Temporary', '', 'temporary')
    assert.throws(() => repo.create('u', 'Too many', '', 'temporary'), /limit/)
    assert.throws(() => repo.get('other', first.id), /not found/)
    Date.now = () => start + 3600001
    assert.throws(() => repo.get('u', first.id), /not found/)
    repo.create('u', 'Capacity restored', '', 'temporary')
  } finally { Date.now = original; db.close() }
})

test('Cat Chat API: owner isolation, CRUD, opt-in, Ollama streaming, cancellation and exports', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cat-chat-api-'))
  let behavior = 'ok', calls = 0, payload: Record<string, any> = {}
  const upstream = createServer(async (req, res) => {
    calls++
    if (behavior === 'http') { res.writeHead(500).end('PRIVATE PROVIDER ERROR'); return }
    if (req.url === '/api/show') { req.resume(); res.end(JSON.stringify({ thinking: { values: [false, true], default: true },
      model_info: { 'general.architecture': 'llama', 'llama.context_length': 4096 } })); return }
    if (req.url === '/api/tags') {
      res.end(JSON.stringify({ models: [{ name: 'fixture:one', size: 1000 }, { name: 'fixture:two', size: 1000 }] })); return
    }
    let body = ''; for await (const part of req) body += part
    payload = JSON.parse(body)
    res.setHeader('content-type', 'application/x-ndjson')
    res.write(JSON.stringify({ message: { content: 'Answer ' }, done: false }) + '\n')
    if (behavior === 'slow') return
    if (behavior === 'disconnect') { res.end(); return }
    if (behavior === 'limit') { res.end(JSON.stringify({ message: { content: 'x'.repeat(16000) }, done: true }) + '\n'); return }
    res.end(JSON.stringify({ message: { content: String(payload.model) }, done: true }) + '\n')
  })
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening')
  const endpoint = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  process.env.CATSTUDY_AI_ENDPOINTS = endpoint
  process.env.CATSTUDY_AI_TIMEOUT_MS = '1500'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const { passwordHash } = await import('./modules/auth/passwords.js')
  const app = createApp()
  let cookie = '', otherCookie = '', uid = '', persistent = '', temporary = ''
  const request = (path: string, method = 'GET', data?: unknown, auth = cookie, origin = 'http://localhost:5173') =>
    app.request('/api' + path, { method, headers: {
      ...(origin ? { origin } : {}), ...(auth ? { cookie: auth } : {}),
      ...(data === undefined ? {} : { 'content-type': 'application/json' })
    }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) })
  const configure = (persistenceEnabled = true) => request('/chat/settings', 'PUT', {
    mode: 'LOCAL_SERVER', endpoint, model: 'fixture:one', consent: true, persistenceEnabled
  })
  const events = async (response: Response) => {
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type')!, /application\/x-ndjson/)
    return (await response.text()).trim().split('\n').map((line) => JSON.parse(line))
  }
  try {
    const setup = await request('/auth/setup', 'POST', { username: 'chat-owner', password: 'chat-password-fixture-123' })
    const setupData = await setup.json(); uid = setupData.user.id
    cookie = setup.headers.get('set-cookie')!.split(';')[0]
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other', 'chat-other', passwordHash('other-password-fixture-123'), 'date')
    const login = await request('/auth/login', 'POST', { username: 'chat-other', password: 'other-password-fixture-123' })
    otherCookie = login.headers.get('set-cookie')!.split(';')[0]
    await t.test('OFF default, no provider calls, auth/Origin and explicit persistence required', async () => {
      assert.equal((await request('/chat/settings', 'GET', undefined, '')).status, 401)
      assert.equal((await request('/chat/conversations', 'POST', {}, cookie, '')).status, 403)
      assert.equal((await request('/chat/conversations', 'POST', {}, cookie, 'https://evil.example')).status, 403)
      const settings = (await (await request('/chat/settings')).json()).settings
      assert.equal(settings.mode, 'OFF'); assert.equal(settings.persistenceEnabled, false)
      assert.equal((await request('/chat/models')).status, 409)
      for (const [path, method, body] of [
        ['/chat/models/profile', 'POST', { model: 'fixture:one' }],
        ['/chat/models/profile', 'PUT', { model: 'fixture:one', profile: {} }],
        ['/chat/models/unload', 'POST', { model: 'fixture:one', confirm: true }]
      ] as const) {
        assert.equal((await request(path, method, body, '')).status, 401)
        assert.equal((await request(path, method, body, cookie, '')).status, 403)
      }
      assert.equal((await request('/chat/models/profile', 'POST', { model: 'fixture:one' })).status, 409)
      assert.equal((await request('/chat/conversations', 'POST', { storage: 'persistent' })).status, 409)
      temporary = (await (await request('/chat/conversations', 'POST', {})).json()).conversation.id
      assert.equal((await request(`/chat/conversations/${temporary}/generate`, 'POST', {
        requestId: randomUUID(), content: 'No provider', consent: true })).status, 409)
      assert.equal(calls, 0)
      assert.equal((await (await request(`/chat/conversations/${temporary}/messages`)).json()).total, 0)
    })
    await t.test('strict inputs, body limits, pagination and no public/cloud endpoints', async () => {
      for (const data of [null, [], { title: '' }, { title: 'x'.repeat(161) }, { owner: 'other' },
        { model: 'model-cloud' }, { model: 'a;cmd' }, { storage: 'cloud' }, { storage: ['persistent'] }])
        assert.equal((await request('/chat/conversations', 'POST', data)).status, 400)
      assert.equal((await request('/chat/conversations?limit=0')).status, 400)
      assert.equal((await request('/chat/conversations?offset=-1')).status, 400)
      assert.equal((await request('/chat/conversations?q=' + 'x'.repeat(201))).status, 400)
      const malformed = await app.request('/api/chat/conversations', { method: 'POST',
        headers: { cookie, origin: 'http://localhost:5173', 'content-type': 'application/json' }, body: '{' })
      assert.equal(malformed.status, 400)
      assert.equal((await request('/chat/conversations', 'POST', { title: 'x'.repeat(25000) })).status, 413)
      for (const bad of ['http://8.8.8.8:11434', endpoint + '/api', 'http://169.254.169.254:80'])
        assert.equal((await request('/chat/settings', 'PUT', { mode: 'LOCAL_SERVER', endpoint: bad,
          model: 'fixture:one', consent: true, persistenceEnabled: true })).status, 400)
      assert.equal(calls, 0)
    })
    await t.test('CRUD, rename/archive/unarchive, message save/search/pagination and isolation', async () => {
      assert.equal((await configure()).status, 200)
      const installed = await (await request('/chat/models')).json()
      assert.deepEqual(installed.models.map((m: { name: string }) => m.name), ['fixture:one', 'fixture:two'])
      persistent = (await (await request('/chat/conversations', 'POST', { title: 'Research', storage: 'persistent' })).json()).conversation.id
      assert.throws(() => db.prepare('INSERT INTO chat_messages VALUES(?,?,?,?,?,?,?,?,?)')
        .run(randomUUID(), persistent, 'other', 1, 'user', 'cross-owner', '', 'date', 'date'), /FOREIGN KEY/)
      assert.equal((await request(`/chat/conversations/${persistent}/messages`, 'POST', { content: 'A searchable zebra' })).status, 201)
      assert.equal((await request(`/chat/conversations/${persistent}/messages`, 'POST', { role: 'assistant', content: 'forged' })).status, 400)
      assert.equal((await request(`/chat/conversations/${persistent}/messages`, 'POST', { content: 'x'.repeat(4001) })).status, 400)
      const found = await (await request('/chat/conversations?q=zebra&limit=1')).json()
      assert.equal(found.total, 1); assert.equal(found.conversations[0].id, persistent)
      assert.equal((await (await request('/chat/conversations?limit=1&offset=1')).json()).conversations.length, 1)
      assert.equal((await request(`/chat/conversations/${persistent}/messages?q=ignored`)).status, 400)
      await request(`/chat/conversations/${persistent}`, 'PATCH', { title: 'ÁRVORE' })
      assert.equal((await (await request('/chat/conversations?q=' + encodeURIComponent('árvore'))).json()).total, 1)
      await request(`/chat/conversations/${persistent}`, 'PATCH', { title: 'Renamed', archived: true })
      assert.equal((await (await request('/chat/conversations?archived=true')).json()).total, 1)
      assert.equal((await request(`/chat/conversations/${persistent}/messages`, 'POST', { content: 'blocked' })).status, 409)
      await request(`/chat/conversations/${persistent}`, 'PATCH', { archived: false, model: 'fixture:two' })
      for (const id of [persistent, temporary]) {
        for (const [suffix, method, body] of [['', 'GET', undefined], ['', 'PATCH', { title: 'steal' }],
          ['', 'DELETE', undefined], ['/messages', 'GET', undefined], ['/messages', 'POST', { content: 'steal' }],
          ['/export', 'GET', undefined], ['/generate', 'POST', { requestId: randomUUID(), consent: true }],
          ['/cancel', 'POST', { requestId: randomUUID() }]] as const)
          assert.equal((await request(`/chat/conversations/${id}${suffix}`, method, body, otherCookie)).status, 404)
      }
      assert.equal((await (await request('/chat/conversations', 'GET', undefined, otherCookie)).json()).total, 0)
      assert.equal((await (await request('/chat/export', 'GET', undefined, otherCookie)).json()).conversations.length, 0)
    })
    await t.test('per-conversation model, completed answers, no Cat Study/old history access', async () => {
      db.prepare('INSERT INTO pages VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run('secret', uid, null, 'STUDY_SECRET', '{"type":"doc"}', 'STUDY_SECRET', '[]', 0, 'date', 'date')
      const result = await events(await request(`/chat/conversations/${persistent}/generate`, 'POST', { requestId: randomUUID(), consent: true }))
      assert.equal(result[0].type, 'start'); assert.equal(result.at(-1).type, 'done')
      assert.equal(result.at(-1).message.model, 'fixture:two')
      assert.equal(payload.model, 'fixture:two')
      assert.doesNotMatch(JSON.stringify(payload), /STUDY_SECRET/)
      assert.equal((db.prepare('SELECT COUNT(*) n FROM ai_history').get() as { n: number }).n, 0)
      assert.equal((await (await request('/ai/settings')).json()).settings.mode, 'OFF')
      assert.equal((await (await request(`/chat/conversations/${persistent}/messages`)).json()).messages.length, 2)
    })
    await t.test('regeneration replaces only on completion and keeps the previous answer on failure', async () => {
      const before = (await (await request(`/chat/conversations/${persistent}/messages`)).json()).messages
      behavior = 'http'
      const failed = await events(await request(`/chat/conversations/${persistent}/regenerate`, 'POST', { requestId: randomUUID(), consent: true }))
      assert.equal(failed.at(-1).type, 'error'); assert.doesNotMatch(JSON.stringify(failed), /PRIVATE PROVIDER/)
      assert.deepEqual((await (await request(`/chat/conversations/${persistent}/messages`)).json()).messages, before)
      behavior = 'ok'
      const done = await events(await request(`/chat/conversations/${persistent}/regenerate`, 'POST', { requestId: randomUUID(), consent: true }))
      assert.equal(done.at(-1).type, 'done'); assert.notEqual(done.at(-1).message.id, before[1].id)
      assert.equal((await (await request(`/chat/conversations/${persistent}/messages`)).json()).total, 2)
      assert.equal(payload.messages.filter((m: any) => m.role !== 'system').length, 1)
    })
    await t.test('cancel is owner/request scoped, concurrent mutations fail, no partial answers saved', async () => {
      await request(`/chat/conversations/${temporary}`, 'PATCH', { model: 'fixture:one' })
      behavior = 'slow'
      const requestId = randomUUID()
      const response = await request(`/chat/conversations/${persistent}/generate`, 'POST', { requestId, content: 'Cancel this', consent: true })
      const reader = response.body!.getReader(); await reader.read()
      assert.equal((await request(`/chat/conversations/${persistent}`, 'PATCH', { title: 'busy' })).status, 409)
      assert.equal((await request(`/chat/conversations/${temporary}/generate`, 'POST', { requestId: randomUUID(), content: 'parallel', consent: true })).status, 409)
      assert.equal((await request(`/chat/conversations/${persistent}/cancel`, 'POST', { requestId: randomUUID() })).status, 404)
      assert.equal((await request(`/chat/conversations/${persistent}/cancel`, 'POST', { requestId }, otherCookie)).status, 404)
      assert.equal((await request(`/chat/conversations/${persistent}/cancel`, 'POST', { requestId })).status, 200)
      let output = ''; const decoder = new TextDecoder()
      while (true) { const part = await reader.read(); if (part.done) break; output += decoder.decode(part.value) }
      assert.match(output, /CANCELLED/)
      const messages = (await (await request(`/chat/conversations/${persistent}/messages`)).json()).messages
      assert.equal(messages.at(-1).content, 'Cancel this'); assert.equal(messages.at(-1).role, 'user')
      behavior = 'ok'
    })
    await t.test('provider failures, timeout, empty consent and OFF revocation do not save partial answers', async () => {
      for (const mode of ['disconnect', 'limit', 'slow']) {
        behavior = mode
        const result = await events(await request(`/chat/conversations/${persistent}/generate`, 'POST', { requestId: randomUUID(), consent: true }))
        assert.equal(result.at(-1).type, 'error')
        assert.equal((await (await request(`/chat/conversations/${persistent}/messages`)).json()).messages.at(-1).role, 'user')
      }
      assert.equal((await request(`/chat/conversations/${persistent}/generate`, 'POST', { requestId: randomUUID(), content: 'No consent' })).status, 400)
      behavior = 'slow'
      const response = await request(`/chat/conversations/${persistent}/generate`, 'POST', { requestId: randomUUID(), consent: true })
      const reader = response.body!.getReader(); await reader.read()
      await request('/chat/settings', 'PUT', { mode: 'OFF', persistenceEnabled: false })
      let output = ''; while (true) { const part = await reader.read(); if (part.done) break; output += new TextDecoder().decode(part.value) }
      assert.match(output, /CANCELLED/)
      const beforeCalls = calls
      assert.equal((await request(`/chat/conversations/${temporary}/generate`, 'POST', { requestId: randomUUID(), content: 'OFF', consent: true })).status, 409)
      assert.equal((await request(`/chat/conversations/${persistent}/messages`, 'POST', { content: 'No persistent write' })).status, 409)
      assert.equal(calls, beforeCalls)
      behavior = 'ok'; await configure()
    })
    await t.test('client disconnect releases generation; deletion during streaming prevents late writes', async () => {
      behavior = 'slow'
      const response = await request(`/chat/conversations/${persistent}/generate`, 'POST', { requestId: randomUUID(), consent: true })
      const reader = response.body!.getReader(); await reader.read(); await reader.cancel()
      let released = false
      for (let i = 0; i < 30; i++) {
        const updated = await request(`/chat/conversations/${persistent}`, 'PATCH', { title: 'Renamed' })
        if (updated.status === 200) { released = true; break }
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      assert.equal(released, true)
      const doomed = (await (await request('/chat/conversations', 'POST', { model: 'fixture:one', storage: 'persistent' })).json()).conversation.id
      const pending = await request(`/chat/conversations/${doomed}/generate`, 'POST', { requestId: randomUUID(), content: 'Delete in flight', consent: true })
      const pendingReader = pending.body!.getReader(); await pendingReader.read()
      assert.equal((await request(`/chat/conversations/${doomed}`, 'DELETE')).status, 200)
      while (!(await pendingReader.read()).done) { /* drain cancellation */ }
      assert.equal((await request(`/chat/conversations/${doomed}`)).status, 404)
      assert.equal((db.prepare('SELECT COUNT(*) n FROM chat_messages WHERE conversation_id=?').get(doomed) as { n: number }).n, 0)
      behavior = 'ok'
    })
    await t.test('bounded context reports omissions and missing model fails without an answer', async () => {
      const bounded = (await (await request('/chat/conversations', 'POST', { model: 'fixture:one' })).json()).conversation.id
      for (let i = 0; i < 5; i++)
        await request(`/chat/conversations/${bounded}/messages`, 'POST', { content: String(i) + 'a'.repeat(599) })
      const result = await events(await request(`/chat/conversations/${bounded}/generate`, 'POST', { requestId: randomUUID(), consent: true }))
      assert.equal(result[0].omittedMessages, 2)
      assert.equal(result.at(-1).type, 'done')
      assert.equal(payload.messages.filter((m: any) => m.role !== 'system').length, 3)
      assert.equal(payload.messages.at(-1).content[0], '4')
      await request(`/chat/conversations/${bounded}`, 'PATCH', { model: 'missing:local' })
      const fail = await events(await request(`/chat/conversations/${bounded}/generate`, 'POST', { requestId: randomUUID(), content: 'missing', consent: true }))
      assert.equal(fail.at(-1).code, 'MODEL')
      assert.equal((await (await request(`/chat/conversations/${bounded}/messages`)).json()).messages.at(-1).role, 'user')
      await request(`/chat/conversations/${bounded}`, 'DELETE')
    })
    await t.test('independent exports, temporary exclusion, V6 unchanged, cascading delete', async () => {
      await request(`/chat/conversations/${temporary}/messages`, 'POST', { content: 'EPHEMERAL_TEXT' })
      const json = await (await request(`/chat/conversations/${persistent}/export`)).json()
      assert.equal(json.format, 'cat-chat-conversation'); assert.ok(json.messages.length)
      assert.equal(json.owner, undefined); assert.equal(json.settings, undefined)
      const markdown = await (await request(`/chat/conversations/${persistent}/export?format=markdown`)).text()
      assert.match(markdown, /# Renamed/); assert.match(markdown, /searchable zebra/)
      const backup = await (await request('/chat/export')).json()
      assert.equal(backup.format, 'cat-chat-backup'); assert.equal(backup.conversations.length, 1)
      assert.doesNotMatch(JSON.stringify(backup), /STUDY_SECRET|EPHEMERAL_TEXT/)
      const study = await (await request('/backup')).json()
      assert.equal(study.version, 7); assert.equal(study.chat, undefined)
      assert.doesNotMatch(JSON.stringify(study), /searchable zebra|Cancel this|EPHEMERAL_TEXT/)
      for (const id of [persistent, temporary]) {
        assert.equal((await request(`/chat/conversations/${id}`, 'DELETE')).status, 200)
        assert.equal((await request(`/chat/conversations/${id}`)).status, 404)
      }
      assert.equal((db.prepare('SELECT COUNT(*) n FROM chat_messages').get() as { n: number }).n, 0)
      assert.deepEqual(db.pragma('foreign_key_check'), [])
    })
  } finally {
    upstream.closeAllConnections(); await new Promise<void>((resolve) => upstream.close(() => resolve()))
    db.close()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-chat-api-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
