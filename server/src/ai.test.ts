import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { MAX_RESPONSE } from './modules/ai/response-limits.js'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import Database from 'better-sqlite3'
import { migrate, migrations } from './persistence/migrations/index.js'
import { localEndpoint } from './modules/ai/validation.js'

test('007 aditiva: banco V6 existente e banco novo, sem alteração de conteúdo', () => {
  for (const existing of [true, false]) {
    const db = new Database(':memory:')
    try {
      db.pragma('foreign_keys = ON')
      if (existing) migrate(db, migrations.slice(0, 6))
      if (existing) {
        db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('owner', 'migration', 'hash', 'date')
        db.prepare('INSERT INTO pages (id,user_id,parent_id,title,content_json,plain_text,tags_json,pinned,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(
          'note',
          'owner',
          null,
          'Preservar',
          '{"type":"doc"}',
          'privado',
          '[]',
          0,
          'date',
          'date'
        )
      }
      const before = existing ? db.prepare('SELECT * FROM pages').all() : []
      migrate(db, migrations.slice(0, 7))
      migrate(db, migrations.slice(0, 7))
      assert.deepEqual(db.prepare('SELECT * FROM pages').all(), before)
      assert.equal((db.prepare('SELECT COUNT(*) n FROM ai_settings').get() as { n: number }).n, 0)
      assert.equal(
        (db.prepare('SELECT COUNT(*) n FROM schema_migrations').get() as { n: number }).n,
        7
      )
      assert.deepEqual(db.pragma('foreign_key_check'), [])
    } finally {
      db.close()
    }
  }
})

test('IA Fase 1: consentimento, OFF, SSRF, streaming, erros, isolamento e cancelamento', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-ai-test-'))
  let behavior = 'ok',
    calls = 0,
    chatCalls = 0,
    connectionsCancelled = 0,
    lastPayload: Record<string, unknown> = {}
  const upstream = createServer(async (req, res) => {
    calls++
    res.on('close', () => {
      if (!res.writableEnded) connectionsCancelled++
    })
    if (behavior === 'tags-timeout') return
    if (behavior === 'http') {
      res.writeHead(500).end('PRIVATE ERROR MUST NOT LEAK')
      return
    }
    if (behavior === 'redirect') {
      res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }).end()
      return
    }
    if (req.url === '/api/tags') {
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify(
          {
            models: [
              { name: 'fixture:tiny', size: 1000 },
              { name: 'fixture-cloud', size: 10 },
              { name: 'remote-alias', size: 10, remote_host: 'https://ollama.com' }
            ]
          },
          null,
          2
        )
      )
      return
    }
    chatCalls++
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    lastPayload = JSON.parse(Buffer.concat(chunks).toString())
    res.setHeader('content-type', 'application/x-ndjson')
    if (behavior === 'timeout') return
    if (behavior === 'malformed') {
      res.end('bad json\n')
      return
    }
    if (behavior === 'disconnect') {
      res.end('{"message":{"content":"parcial"}}\n')
      return
    }
    if (behavior === 'limit') {
      res.end(JSON.stringify({ message: { content: 'x'.repeat(MAX_RESPONSE + 1) }, done: true }) + '\n')
      return
    }
    res.write('{"message":{"content":"Texto"},"done":false}\n')
    if (behavior === 'slow') return
    res.end('{"message":{"content":" seguro"},"done":true}\n')
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  const address = upstream.address() as { port: number }
  const endpoint = `http://127.0.0.1:${address.port}`
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  process.env.CATSTUDY_AI_ENDPOINTS = endpoint
  process.env.CATSTUDY_AI_TIMEOUT_MS = '1500'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const { passwordHash } = await import('./modules/auth/passwords.js')
  const app = createApp()
  let cookie = '',
    secondCookie = ''
  const request = (path: string, method = 'GET', data?: unknown, auth = cookie) =>
    app.request(`/api${path}`, {
      method,
      headers: {
        origin: 'http://localhost:5173',
        ...(auth ? { cookie: auth } : {}),
        ...(data !== undefined ? { 'content-type': 'application/json' } : {})
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {})
    })
  const config = {
    mode: 'LOCAL_SERVER',
    endpoint,
    model: 'fixture:tiny',
    consent: true,
    historyEnabled: false
  }
  const input = () => ({
    requestId: randomUUID(),
    messages: [{ role: 'user', content: 'Explique o exemplo.' }],
    action: 'chat'
  })
  try {
    const setup = await request('/auth/setup', 'POST', {
      username: 'ai-fixture',
      password: 'ai-fixture-password-123'
    })
    cookie = setup.headers.get('set-cookie')!.split(';')[0]
    const owner = (await setup.json()).user.id
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(
      'other',
      'ai-other',
      passwordHash('other-password-123'),
      'date'
    )
    const login = await request(
      '/auth/login',
      'POST',
      { username: 'ai-other', password: 'other-password-123' },
      ''
    )
    secondCookie = login.headers.get('set-cookie')!.split(';')[0]
    const note = (
      await (
        await request('/pages', 'POST', {
          title: 'Nota pessoal',
          content: {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'SEGREDO-DO-PROPRIETARIO' }] }
            ]
          }
        })
      ).json()
    ).page
    const before = db.prepare('SELECT * FROM pages WHERE id=?').get(note.id)
    await t.test('sem autenticação, origem, OFF e configuração sem rede', async () => {
      for (const [path, method] of [
        ['/ai/settings', 'GET'],
        ['/ai/models', 'GET'],
        ['/ai/chat', 'POST'],
        ['/ai/export', 'GET'],
        ['/ai/data', 'DELETE']
      ] as const)
        assert.equal(
          (await request(path, method, method === 'POST' ? input() : undefined, '')).status,
          401
        )
      assert.equal((await (await request('/ai/settings')).json()).settings.mode, 'OFF')
      assert.equal((await request('/ai/chat', 'POST', input())).status, 409)
      assert.equal((await request('/ai/models')).status, 409)
      assert.equal(
        (await request('/ai/settings', 'PUT', { ...config, consent: false })).status,
        400
      )
      assert.equal(
        (await request('/ai/settings', 'PUT', { ...config, mode: 'EXTERNAL' })).status,
        400
      )
      assert.equal(
        (await request('/ai/settings', 'PUT', { ...config, mode: 'BROWSER' })).status,
        400
      )
      assert.equal(
        (
          await app.request('/api/ai/settings', {
            method: 'PUT',
            headers: { cookie, 'content-type': 'application/json' },
            body: JSON.stringify(config)
          })
        ).status,
        403
      )
      assert.equal(
        (
          await app.request('/api/ai/settings', {
            method: 'PUT',
            headers: { cookie, origin: 'https://evil.example', 'content-type': 'application/json' },
            body: JSON.stringify(config)
          })
        ).status,
        403
      )
      assert.equal(calls, 0)
      assert.equal((await request('/ai/settings', 'PUT', config)).status, 200)
      assert.equal(calls, 0, 'Salvar configuração não carrega modelo')
    })
    await t.test('endpoint aprovado exato e proteção SSRF sem DNS/redirecionamento', async () => {
      for (const value of [
        'http://169.254.169.254:80',
        'http://8.8.8.8:11434',
        'http://0.0.0.0:11434',
        'http://example.com:11434',
        'file:///tmp/a',
        'http://user:secret@127.0.0.1:11434',
        'http://127.0.0.1:11434/api',
        'http://127.0.0.1:11434/?url=evil'
      ])
        assert.throws(() => localEndpoint(value))
      assert.equal(
        (await request('/ai/settings', 'PUT', { ...config, endpoint: 'http://127.0.0.1:11435' }))
          .status,
        400
      )
      assert.equal(
        (await request('/ai/settings', 'PUT', { ...config, model: 'model:cloud' })).status,
        400
      )
      behavior = 'redirect'
      assert.equal((await request('/ai/models')).status, 409)
      behavior = 'ok'
    })
    await t.test('modelos locais, resposta transmitida e histórico opt-in', async () => {
      const models = await (await request('/ai/models')).json()
      assert.deepEqual(
        models.models.map((m: { name: string }) => m.name),
        ['fixture:tiny']
      )
      const response = await request('/ai/chat', 'POST', input())
      const events = (await response.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      assert.deepEqual(
        events.map((e) => e.type),
        ['token', 'token', 'done']
      )
      assert.equal(
        (lastPayload.messages as { content: string }[]).some((m) =>
          m.content.includes('SEGREDO-DO-PROPRIETARIO')
        ),
        false
      )
      assert.equal(lastPayload.keep_alive, '5m')
      process.env.CATSTUDY_AI_KEEP_ALIVE = '0'
      await (await request('/ai/chat', 'POST', input())).text()
      assert.equal(lastPayload.keep_alive, 0)
      delete process.env.CATSTUDY_AI_KEEP_ALIVE
      assert.equal((db.prepare('SELECT COUNT(*) n FROM ai_history').get() as { n: number }).n, 0)
      await request('/ai/settings', 'PUT', { ...config, historyEnabled: true })
      await (await request('/ai/chat', 'POST', input())).text()
      assert.equal((await (await request('/ai/export')).json()).history.length, 1)
      assert.equal(
        (await (await request('/ai/export', 'GET', undefined, secondCookie)).json()).history.length,
        0
      )
      assert.equal(
        (await (await request('/ai/settings', 'GET', undefined, secondCookie)).json()).settings
          .mode,
        'OFF'
      )
    })
    await t.test('sem leitura por ID ou alteração de notas/avaliações por IA', async () => {
      const gradesBefore = db.prepare('SELECT * FROM assessment_grades').all()
      const overridesBefore = db.prepare('SELECT * FROM topic_overrides').all()
      assert.equal((await request('/ai/chat', 'POST', { ...input(), noteId: note.id })).status, 400)
      for (const action of ['correct', 'summarize', 'explain', 'translate']) {
        const result = await (
          await request('/ai/chat', 'POST', {
            ...input(),
            action,
            selection: 'Texto a corrigir.',
            language: 'inglês'
          })
        ).text()
        assert.match(result, /"type":"done"/)
      }
      assert.deepEqual(db.prepare('SELECT * FROM pages WHERE id=?').get(note.id), before)
      assert.deepEqual(db.prepare('SELECT * FROM assessment_grades').all(), gradesBefore)
      assert.deepEqual(db.prepare('SELECT * FROM topic_overrides').all(), overridesBefore)
      assert.equal((await request(`/pages/${note.id}`, 'GET', undefined, secondCookie)).status, 404)
      const backup = await (await request('/backup')).json()
      assert.equal(backup.version, 6)
      assert.equal('ai' in backup, false)
      for (let version = 1; version <= 6; version++) {
        const legacy: Record<string, unknown> = { ...backup, version }
        if (version < 6) delete legacy.curriculumImport
        if (version < 5) delete legacy.dashboard
        if (version < 4) delete legacy.learning
        if (version < 3) delete legacy.exercises
        if (version < 2) delete legacy.curriculum
        assert.equal((await request('/backup/import', 'POST', legacy)).status, 200)
      }
    })
    await t.test('erros do provedor, timeout, desconexão e limites', async () => {
      for (const [scenario, code] of [
        ['http', 'UNAVAILABLE'],
        ['timeout', 'TIMEOUT'],
        ['malformed', 'PROTOCOL'],
        ['disconnect', 'DISCONNECTED'],
        ['limit', 'LIMIT']
      ]) {
        process.env.CATSTUDY_AI_TIMEOUT_MS = scenario === 'timeout' ? '80' : '1500'
        behavior = scenario
        const text = await (await request('/ai/chat', 'POST', input())).text()
        assert.match(text, new RegExp(`"code":"${code}"`))
        assert.doesNotMatch(text, /PRIVATE ERROR/)
      }
      behavior = 'tags-timeout'
      process.env.CATSTUDY_AI_TIMEOUT_MS = '80'
      assert.equal((await request('/ai/models')).status, 409)
      behavior = 'ok'
      process.env.CATSTUDY_AI_TIMEOUT_MS = '1500'
      const huge = { ...input(), messages: [{ role: 'user', content: 'a'.repeat(4001) }] }
      assert.equal((await request('/ai/chat', 'POST', huge)).status, 400)
    })
    await t.test('cancelamento por proprietário, concorrência e OFF durante geração', async () => {
      behavior = 'slow'
      const data = input()
      const response = await request('/ai/chat', 'POST', data),
        reader = response.body!.getReader()
      await reader.read()
      assert.equal(
        (await request('/ai/cancel', 'POST', { requestId: data.requestId }, secondCookie)).status,
        404
      )
      assert.equal((await request('/ai/chat', 'POST', input())).status, 409)
      assert.equal((await request('/ai/cancel', 'POST', { requestId: data.requestId })).status, 200)
      let rest = ''
      for (;;) {
        const next = await reader.read()
        if (next.done) break
        rest += new TextDecoder().decode(next.value)
      }
      assert.match(rest, /CANCELLED/)
      const dropped = await request('/ai/chat', 'POST', input())
      const droppedReader = dropped.body!.getReader()
      await droppedReader.read()
      const historyBeforeDrop = (await (await request('/ai/export')).json()).history.length
      await droppedReader.cancel()
      await new Promise((resolve) => setTimeout(resolve, 30))
      assert.equal((await (await request('/ai/export')).json()).history.length, historyBeforeDrop)
      const another = await request('/ai/chat', 'POST', input()),
        anotherReader = another.body!.getReader()
      await anotherReader.read()
      await request('/ai/settings', 'PUT', { mode: 'OFF' })
      while (!(await anotherReader.read()).done) {}
      const beforeCalls = calls
      assert.equal((await request('/ai/chat', 'POST', input())).status, 409)
      assert.equal(calls, beforeCalls)
      assert.ok(chatCalls > 0)
      assert.ok(connectionsCancelled > 0)
    })
    await t.test(
      'exportação separada, exclusão de dados e isolamento por proprietário',
      async () => {
        await request('/ai/settings', 'PUT', config)
        await request('/ai/data', 'DELETE', undefined, secondCookie)
        assert.ok((await (await request('/ai/export')).json()).history.length > 0)
        assert.equal((await request('/ai/data', 'DELETE')).status, 200)
        const data = await (await request('/ai/export')).json()
        assert.equal(data.settings.mode, 'OFF')
        assert.deepEqual(data.history, [])
        assert.deepEqual(db.prepare('SELECT * FROM pages WHERE id=?').get(note.id), before)
        assert.equal(db.prepare('SELECT * FROM ai_settings WHERE user_id=?').get(owner), undefined)
      }
    )
  } finally {
    upstream.closeAllConnections()
    await new Promise<void>((resolve) => upstream.close(() => resolve()))
    db.close()
    assert.ok(
      resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
        directory.includes('catstudy-ai-test-')
    )
    rmSync(directory, { recursive: true, force: true })
  }
})
