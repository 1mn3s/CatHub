import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { GeminiAdapter, GEMINI_ENDPOINT } from './modules/ai/gemini.js'
import { settingsInput } from './modules/ai/validation.js'
import type { ChatInput } from './modules/ai/types.js'
import Database from 'better-sqlite3'
import { migrate, migrations } from './persistence/migrations/index.js'

test('migração Gemini preserva configurações existentes e aceita o novo modo', () => {
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys = ON')
    migrate(db, migrations.slice(0, 21))
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('owner', 'owner', 'hash', 'date')
    db.prepare('INSERT INTO ai_settings VALUES(?,?,?,?,?,?,?)').run('owner', 'LOCAL_SERVER', 'http://127.0.0.1:11434', 'local-model', 1, 1, 'date')
    const before = db.prepare('SELECT * FROM ai_settings').all()
    migrate(db)
    migrate(db)
    assert.deepEqual(db.prepare('SELECT * FROM ai_settings').all(), before)
    db.prepare('UPDATE ai_settings SET mode=?,endpoint=? WHERE user_id=?').run('GEMINI', GEMINI_ENDPOINT, 'owner')
    assert.deepEqual(db.pragma('foreign_key_check'), [])
  } finally { db.close() }
})

test('Gemini: API autenticada, streaming, contexto, chave privada e falhas sem persistência parcial', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cathub-gemini-'))
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  process.env.GEMINI_API_KEY = 'fixture-private-key'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const app = createApp()
  let behavior = 'ok'
  let calls = 0
  let payload: any
  let entered: (() => void) | undefined
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init: RequestInit) => {
    calls++
    assert.equal(new URL(url).origin, GEMINI_ENDPOINT)
    assert.equal((init.headers as Record<string, string>)['x-goog-api-key'], 'fixture-private-key')
    assert.equal(init.redirect, 'error')
    if (behavior === 'slow') {
      entered?.()
      return await new Promise<Response>((_resolve, reject) => {
        const abort = () => reject(init.signal?.reason)
        if (init.signal?.aborted) abort()
        else init.signal?.addEventListener('abort', abort, { once: true })
      })
    }
    if (behavior === 'quota') return new Response('fixture-private-key: private details', { status: 429 })
    if (String(url).includes('/models?')) return Response.json({ models: [
      { name: 'models/gemini-test', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/embedding', supportedGenerationMethods: ['embedContent'] }
    ] })
    payload = JSON.parse(init.body as string)
    const encoder = new TextEncoder()
    const events = [
      { candidates: [{ content: { parts: [{ text: 'raciocínio privado', thought: true }, { text: 'Olá ' }] } }] },
      { candidates: [{ content: { parts: [{ text: 'mundo' }] }, ...(behavior === 'disconnect' ? {} : { finishReason: 'STOP' }) }] }
    ].map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join('')
    const bytes = encoder.encode(behavior === 'malformed' ? 'data: invalid\n\n' : events)
    return new Response(new ReadableStream({ start(controller) {
      // Fragment UTF-8, JSON and SSE separators across network chunks.
      for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3))
      controller.close()
    } }))
  })
  const base = { mode: 'GEMINI', endpoint: '', model: 'gemini-test', consent: true, historyEnabled: true }
  const input: ChatInput = { requestId: randomUUID(), messages: [{ role: 'user', content: 'Olá' }], action: 'chat', selection: '', language: 'pt' }
  try {
    await t.test('validação recusa consentimento ausente, endpoint arbitrário e modelo malicioso', () => {
      assert.throws(() => settingsInput({ ...base, consent: false }))
      assert.throws(() => settingsInput({ ...base, endpoint: 'https://attacker.invalid' }))
      assert.throws(() => settingsInput({ ...base, model: '../secret' }))
      assert.equal(settingsInput(base).endpoint, GEMINI_ENDPOINT)
    })
    const setup = await app.request('/api/auth/setup', {
      method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'gemini-owner', password: 'fixture-password-123' })
    })
    assert.equal(setup.status, 201)
    const cookie = setup.headers.get('set-cookie')!.split(';')[0]
    const request = (path: string, body?: unknown, method = 'POST') => app.request(`/api/ai/${path}`, {
      method: body === undefined ? 'GET' : method,
      headers: { cookie, origin: 'http://localhost:5173', 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
    await t.test('OFF não chama provedor; API requer autenticação', async () => {
      const res = await request('chat', input)
      assert.equal(res.status, 409)
      assert.equal(calls, 0)
      assert.equal((await app.request('/api/ai/models')).status, 401)
    })
    const saved = await request('settings', base, 'PUT')
    assert.equal(saved.status, 200)
    assert.equal((await saved.json() as any).provider, 'gemini')
    await t.test('lista modelos compatíveis e mantém chave fora das configurações', async () => {
      const res = await request('models')
      assert.deepEqual((await res.json() as any).models, [{ name: 'gemini-test', size: 0 }])
      assert.ok(!(await (await request('settings')).text()).includes('fixture-private-key'))
    })
    const conversation = await (await request('conversations', { title: 'Gemini' })).json() as any
    const conversationId = conversation.conversation?.id || conversation.id
    assert.ok(conversationId)
    await t.test('streaming persiste resposta completa e envia anexos e imagens', async () => {
      const res = await request('chat', { ...input, conversationId,
        attachments: [{ name: 'nota.txt', content: 'conteúdo anexado' }],
        images: [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64')]
      })
      const text = await res.text()
      assert.equal(res.status, 200)
      assert.ok(text.includes('"type":"done"'), text)
      assert.ok(!text.includes('raciocínio privado'))
      assert.ok(JSON.stringify(payload).includes('conteúdo anexado'))
      assert.ok(!JSON.stringify(payload).includes('100% local'))
      assert.equal(payload.contents.at(-1).parts.at(-1).inlineData.mimeType, 'image/png')
      const detail = await (await request(`conversations/${conversationId}`)).json() as any
      assert.equal((detail.conversation || detail).messages.at(-1).content, 'Olá mundo')
    })
    for (const failure of ['quota', 'disconnect', 'malformed']) {
      await t.test(`${failure}: erro seguro e sem salvar turno parcial`, async () => {
        behavior = failure
        const res = await request('chat', { ...input, requestId: randomUUID(), conversationId })
        const text = await res.text()
        assert.ok(text.includes('"type":"error"'), text)
        assert.ok(!text.includes('fixture-private-key'))
        const detail = await (await request(`conversations/${conversationId}`)).json() as any
        assert.equal((detail.conversation || detail).messages.length, 2)
      })
    }
    await t.test('cancelamento interrompe chamada e não salva turno', async () => {
      const service = await import('./modules/ai/service.js')
      const owner = db.prepare('SELECT id FROM users WHERE username=?').get('gemini-owner') as { id: string }
      behavior = 'slow'
      const started = new Promise<void>(resolve => { entered = resolve })
      const operation = service.start(owner.id, { ...input, requestId: randomUUID(), conversationId })
      const pending = operation.output.next()
      await started
      service.stop(owner.id)
      await assert.rejects(pending, /cancelada/)
      assert.equal(operation.signal.aborted, true)
      const detail = await (await request(`conversations/${conversationId}`)).json() as any
      assert.equal((detail.conversation || detail).messages.length, 2)
    })
    await t.test('sem chave falha antes da chamada externa', async () => {
      delete process.env.GEMINI_API_KEY
      const before = calls
      await assert.rejects(async () => { for await (const token of new GeminiAdapter().generate(settingsInput(base), input, new AbortController().signal)) void token }, /GEMINI_API_KEY/)
      assert.equal(calls, before)
    })
  } finally {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
