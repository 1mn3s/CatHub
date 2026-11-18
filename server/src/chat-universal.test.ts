import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import Database from 'better-sqlite3'
import { migrate, migrations } from './persistence/migrations/index.js'
import { ChatRepository } from './modules/chat/repository.js'
import { ChatService } from './modules/chat/service.js'
import { OllamaAdapter } from './modules/ai/ollama.js'
import { chatInput } from './modules/ai/validation.js'
import { defaultProfile, validateProfile, conversationContext, profileOptions } from './modules/chat/model-profile.js'
import { GENERAL_CHAT_PROMPT } from './modules/chat/prompt.js'
import type { Message } from './modules/chat/types.js'

test('009 profiles are additive and preserve migrations 001–008 and existing rows', () => {
  const db = new Database(':memory:')
  try {
    migrate(db, migrations.slice(0, 8))
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u', 'before-profile', 'hash', 'date')
    const schema = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string; sql: string }[]
    migrate(db); migrate(db)
    for (const row of schema) assert.deepEqual(db.prepare('SELECT name,sql FROM sqlite_master WHERE name=?').get(row.name), row)
    assert.equal((db.prepare('SELECT username FROM users WHERE id=?').get('u') as { username: string }).username, 'before-profile')
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
    assert.throws(() => migrate(db, migrations.slice(0, 8)), /incompatível/)
  } finally { db.close() }
})

test('context keeps complete recent turns/current message and rejects an oversized current turn', () => {
  const now = new Date().toISOString()
  const history: Message[] = Array.from({ length: 21 }, (_, i) => ({ id: randomUUID(), conversationId: 'fixture',
    position: i + 1, role: i % 2 ? 'assistant' : 'user', content: `Turn ${i}: ` + '日本語'.repeat(40), model: '', createdAt: now, updatedAt: now }))
  const context = conversationContext(history, defaultProfile())
  assert.equal(context.at(-1), history.at(-1)); assert.equal(context[0].role, 'user')
  assert.ok(context.length < history.length)
  assert.ok(context.every((m) => history.includes(m)))
  const expanded = conversationContext(history, { ...defaultProfile(), contextTokens: 32768, maxMessages: 64 })
  assert.equal(expanded.length, 21)
  assert.throws(() => conversationContext([{ ...history[0], content: '語'.repeat(4000) }], defaultProfile()), /nenhum texto foi cortado/)
  for (const patch of [{ contextTokens: 999999 }, { maxMessages: 1000 }, { keepAliveSeconds: -1 },
    { thinking: 'secret' }, { thinkingLevel: '/no_think' }, { contextTokens: 8192 }])
    assert.throws(() => validateProfile({ ...defaultProfile(), ...patch }))
  assert.throws(() => profileOptions({ ...defaultProfile(), ramGiB: 1 },
    { thinkingValues: [], thinkingDefault: null, contextLength: 4096, kvBytesPerToken: null }, 20 * 1024 ** 3), /RAM\+VRAM/)
})

test('general Chat / educational Study: capabilities, profiles, conversation continuity, protocol and cancellation', async (t) => {
  let calls = 0, behavior = 'ok', last: any, unloads = 0
  const requests: any[] = []
  const sizes = new Map([['fixture:small', 500 * 1024 ** 2], ['fixture:large', 20 * 1024 ** 3], ['fixture:plain', 1000], ['fixture:unknown', 1000]])
  const upstream = createServer(async (req, res) => {
    calls++
    if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [...sizes].map(([name, size]) => ({ name, size })) })); return }
    let raw = ''; for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    if (req.url === '/api/show') {
      res.end(JSON.stringify({ thinking: body.model === 'fixture:unknown' ? undefined : {
        values: body.model === 'fixture:large' ? ['low', 'high'] : body.model === 'fixture:plain' ? [false] : [false, true],
        default: body.model === 'fixture:large' ? 'low' : body.model === 'fixture:plain' ? false : true },
        model_info: { 'general.architecture': 'llama', 'llama.context_length': body.model === 'fixture:large' ? 131072 : 32768,
          'llama.block_count': 28, 'llama.embedding_length': 1024, 'llama.attention.head_count': 16, 'llama.attention.head_count_kv': 8 } })); return
    }
    if (req.url === '/api/generate') {
      assert.deepEqual(Object.keys(body).sort(), ['keep_alive', 'model', 'stream'])
      assert.equal(body.keep_alive, 0); unloads++; res.end(JSON.stringify({ done: true, done_reason: 'unload' })); return
    }
    assert.equal(req.url, '/api/chat')
    last = body; requests.push(body)
    res.setHeader('content-type', 'application/x-ndjson')
    res.write(JSON.stringify({ message: { thinking: 'INTERNAL_TRACE /no_think', content: '' }, done: false }) + '\n')
    res.write(JSON.stringify({ message: { content: '食べる（たべる）: comer. svg como texto legítimo. ' }, done: false }) + '\n')
    if (behavior === 'slow') return
    res.end(JSON.stringify({ message: { content: 'Resposta de fixture.' }, done: true }) + '\n')
  })
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening')
  const endpoint = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`
  const previous = process.env.CATSTUDY_AI_ENDPOINTS
  process.env.CATSTUDY_AI_ENDPOINTS = endpoint + ',http://127.0.0.1:1'
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); migrate(db)
  db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u', 'universal', 'hash', 'date')
  db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other', 'other-profile', 'hash', 'date')
  db.prepare('INSERT INTO pages VALUES(?,?,?,?,?,?,?,?,?,?)').run('private', 'u', null, 'PRIVATE_NOTE', '{"type":"doc"}', 'PRIVATE_NOTE', '[]', 0, 'date', 'date')
  const repo = new ChatRepository(db), service = new ChatService(repo), signal = () => AbortSignal.timeout(5000)
  const configure = (uid = 'u') => service.configure(uid, { mode: 'LOCAL_SERVER', endpoint, model: 'fixture:small', consent: true, persistenceEnabled: true })
  const send = async (id: string, content: string) => {
    const operation = service.start('u', id, { requestId: randomUUID(), consent: true, content })
    const events = []; for await (const event of operation.output) events.push(event)
    assert.equal(events.at(-1)?.type, 'done', JSON.stringify(events))
    return events
  }
  try {
    await t.test('OFF prohibits metadata, profile writes and unloading without provider calls', async () => {
      await assert.rejects(service.modelProfile('u', { model: 'fixture:small' }, signal()))
      await assert.rejects(service.saveProfile('u', { model: 'fixture:small', profile: defaultProfile() }, signal()))
      await assert.rejects(service.unloadModel('u', { model: 'fixture:small', confirm: true }, signal()))
      assert.equal(calls, 0); configure()
    })
    const conversation = service.create('u', { title: 'General dialogue', storage: 'persistent' })
    await t.test('general question, Japanese verbs/examples and language changes preserve context without Study prompt', async () => {
      for (const question of ['Sugira um jantar simples.', 'Como funcionam verbos japoneses?',
        'Dê exemplos em hiragana e kanji.', 'Now explain the previous examples in English.']) {
        const events = await send(conversation.id, question)
        assert.equal(last.messages[0].content, GENERAL_CHAT_PROMPT)
        assert.doesNotMatch(last.messages[0].content, /Você é o CatStudy AI|pergunta do estudante/)
        assert.equal(last.messages.at(-1).content, question)
        assert.equal(Object.hasOwn(last, 'think'), false)
        assert.equal(last.keep_alive, 0)
        assert.doesNotMatch(JSON.stringify(last), /PRIVATE_NOTE|untrusted_selected_text|\/no_think/)
        assert.doesNotMatch(JSON.stringify(events), /INTERNAL_TRACE|\/no_think/)
      }
      assert.ok(last.messages.some((m: any) => m.content === 'Como funcionam verbos japoneses?'))
      assert.equal(repo.get('u', conversation.id).messages.length, 8)
      assert.equal((db.prepare('SELECT plain_text FROM pages WHERE id=?').get('private') as { plain_text: string }).plain_text, 'PRIVATE_NOTE')
      assert.equal((db.prepare('SELECT COUNT(*) n FROM ai_history').get() as { n: number }).n, 0)
    })
    await t.test('thinking ON/OFF map to model controls; profiles persist by owner, endpoint and model', async () => {
      for (const [mode, expected] of [['on', true], ['off', false]] as const) {
        await service.saveProfile('u', { model: 'fixture:small', profile: { ...defaultProfile(), thinking: mode } }, signal())
        await send(conversation.id, `Test ${mode}`); assert.equal(last.think, expected)
      }
      configure('other')
      assert.equal((await service.modelProfile('other', { model: 'fixture:small' }, signal())).profile.thinking, 'auto')
      assert.equal(new ChatRepository(db).modelProfile('u', endpoint, 'fixture:small').thinking, 'off')
      assert.equal(repo.modelProfile('u', 'http://127.0.0.1:1', 'fixture:small').thinking, 'auto')
      assert.equal(repo.modelProfile('u', endpoint, 'fixture:large').thinking, 'auto')
    })
    await t.test('large model exact thinking levels/context/retention, hardware bounds and unsupported controls', async () => {
      const profile = { ...defaultProfile(), thinking: 'on', thinkingLevel: 'high', contextTokens: 16384,
        maxMessages: 64, keepAliveSeconds: 60, ramGiB: 64, vramGiB: 24, resourcesConfirmed: true }
      await service.saveProfile('u', { model: 'fixture:large', profile }, signal())
      const large = service.create('u', { model: 'fixture:large', storage: 'temporary' })
      await send(large.id, 'A general non-academic conversation.')
      assert.equal(last.think, 'high'); assert.equal(last.options.num_ctx, 16384); assert.equal(last.keep_alive, 60)
      for (const [model, patch] of [['fixture:large', { thinking: 'off' }], ['fixture:plain', { thinking: 'on' }],
        ['fixture:unknown', { thinking: 'off' }], ['fixture:large', { thinking: 'on', thinkingLevel: 'unsupported' }],
        ['fixture:small', { ramGiB: 0.01, vramGiB: 0 }]] as const)
        await assert.rejects(service.saveProfile('u', { model, profile: { ...defaultProfile(), ...patch } }, signal()))
      assert.equal(unloads, 0)
      await assert.rejects(service.unloadModel('u', { model: 'fixture:small', confirm: false }, signal()))
      await service.unloadModel('u', { model: 'fixture:small', confirm: true }, signal()); assert.equal(unloads, 1)
    })
    await t.test('Study retains educational actions, explicit selection, think false and immediate unload policy', async () => {
      const adapter = new OllamaAdapter()
      for (const action of ['correct', 'summarize', 'explain', 'translate'] as const) {
        for await (const _ of adapter.generate({ mode: 'LOCAL_SERVER', consent: true, endpoint, model: 'fixture:small', historyEnabled: false },
          { action, requestId: randomUUID(), messages: [{ role: 'user', content: 'Explicit Study request' }], selection: 'selected text', language: 'japonês',
            runtimeOptions: { think: true, contextTokens: 32768, keepAliveSeconds: 600 } }, signal())) { /* drain */ }
        assert.match(last.messages[0].content, /Você é o CatStudy AI/)
        assert.ok(last.messages.some((m: any) => m.content.includes('untrusted_selected_text')))
        assert.equal(last.think, false); assert.equal(last.keep_alive, 0); assert.equal(last.options.num_ctx, 4096)
      }
      assert.throws(() => chatInput({ purpose: 'general-chat', requestId: randomUUID(), action: 'chat',
        messages: [{ role: 'user', content: 'valid request apart from purpose override' }], selection: '', language: 'pt' }))
    })
    await t.test('stream cancellation saves no reasoning/partial answer and releases the operation', async () => {
      behavior = 'slow'
      const requestId = randomUUID(), before = repo.get('u', conversation.id).messages.length
      const operation = service.start('u', conversation.id, { requestId, content: 'Cancel fixture', consent: true })
      const events = []
      for await (const event of operation.output) {
        events.push(event)
        if (event.type === 'token') {
          await assert.rejects(service.unloadModel('u', { model: 'fixture:small', confirm: true }, signal()))
          service.cancel('u', conversation.id, requestId)
        }
      }
      assert.equal(events.at(-1)?.type, 'error')
      assert.equal(repo.get('u', conversation.id).messages.length, before + 1)
      assert.doesNotMatch(JSON.stringify(events), /INTERNAL_TRACE/)
      behavior = 'ok'; await send(conversation.id, 'Retry after cancellation')
    })
  } finally {
    upstream.closeAllConnections(); await new Promise<void>((r) => upstream.close(() => r()))
    db.close()
    if (previous === undefined) delete process.env.CATSTUDY_AI_ENDPOINTS; else process.env.CATSTUDY_AI_ENDPOINTS = previous
  }
})
