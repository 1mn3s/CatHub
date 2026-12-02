import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { migrate, migrations } from './persistence/migrations/index.js'
import { settingsInput } from './modules/ai/validation.js'
import {
  CloudOpenAIAdapter,
  deleteUserCloudKeys,
  listCloudProviderStatuses,
  readStoredCloudKey,
  resolveCloudApiKey,
  writeCloudApiKey
} from './modules/ai/cloud-providers.js'

test('023 aditiva: permite modo CLOUD em ai_settings preservando dados existentes', () => {
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys = ON')
    migrate(db, migrations.slice(0, 22))
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u1', 'tester', 'hash', '2026-01-01')
    db.prepare(
      'INSERT INTO ai_settings(user_id, mode, endpoint, model, consent, history_enabled, updated_at) VALUES(?,?,?,?,?,?,?)'
    ).run('u1', 'GEMINI', 'https://generativelanguage.googleapis.com', 'gemini-2.5-flash', 1, 1, '2026-01-01')

    migrate(db, migrations)
    migrate(db, migrations)

    const preserved = db.prepare('SELECT mode, model FROM ai_settings WHERE user_id=?').get('u1') as {
      mode: string
      model: string
    }
    assert.deepEqual(preserved, { mode: 'GEMINI', model: 'gemini-2.5-flash' })

    db.prepare(
      'UPDATE ai_settings SET mode=?, endpoint=?, model=? WHERE user_id=?'
    ).run('CLOUD', 'https://api.openai.com/v1', 'gpt-4o-mini', 'u1')
    const updated = db.prepare('SELECT mode, endpoint, model FROM ai_settings WHERE user_id=?').get('u1') as {
      mode: string
      endpoint: string
      model: string
    }
    assert.deepEqual(updated, {
      mode: 'CLOUD',
      endpoint: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini'
    })
    assert.deepEqual(db.pragma('foreign_key_check'), [])
  } finally {
    db.close()
  }
})

test('settingsInput valida provedores CLOUD aprovados e bloqueia SSRF/origens arbitrárias', () => {
  const ok = settingsInput({
    mode: 'CLOUD',
    endpoint: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.5-flash',
    consent: true,
    historyEnabled: true
  })
  assert.equal(ok.mode, 'CLOUD')
  assert.equal(ok.endpoint, 'https://openrouter.ai/api/v1')
  assert.equal(ok.model, 'google/gemini-2.5-flash')

  assert.throws(
    () =>
      settingsInput({
        mode: 'CLOUD',
        endpoint: 'https://evil.example/v1',
        model: 'gpt-4o-mini',
        consent: true,
        historyEnabled: false
      }),
    /não aprovado/i
  )

  assert.throws(
    () =>
      settingsInput({
        mode: 'CLOUD',
        endpoint: 'http://169.254.169.254/latest',
        model: 'gpt-4o-mini',
        consent: true,
        historyEnabled: false
      }),
    /não aprovado/i
  )

  assert.throws(
    () =>
      settingsInput({
        mode: 'CLOUD',
        endpoint: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
        consent: false,
        historyEnabled: false
      }),
    /Autorize/i
  )
})

test('Armazenamento local de chaves em nuvem: isolamento por usuário, mascaramento e remoção', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-cloud-keys-'))
  try {
    writeCloudApiKey('user-a', 'gemini', 'AIza-secret-test-key-123', dir)
    writeCloudApiKey('user-a', 'openai', 'sk-test-openai-456', dir)

    assert.equal(readStoredCloudKey('user-a', 'gemini', dir), 'AIza-secret-test-key-123')
    assert.equal(readStoredCloudKey('user-b', 'gemini', dir), '')
    assert.equal(resolveCloudApiKey('user-a', 'openai', dir), 'sk-test-openai-456')

    const statuses = listCloudProviderStatuses(
      'user-a',
      {
        mode: 'GEMINI',
        endpoint: 'https://generativelanguage.googleapis.com',
        model: 'gemini-2.5-flash',
        consent: true,
        historyEnabled: true
      },
      dir
    )
    const serialized = JSON.stringify(statuses)
    assert.equal(serialized.includes('AIza-secret-test-key-123'), false)
    assert.equal(serialized.includes('sk-test-openai-456'), false)
    assert.equal(statuses.find((p) => p.id === 'gemini')?.localConfigured, true)
    assert.equal(statuses.find((p) => p.id === 'gemini')?.active, true)
    assert.equal(statuses.find((p) => p.id === 'openai')?.localConfigured, true)
    assert.equal(statuses.find((p) => p.id === 'groq')?.localConfigured, false)

    // Removing single key
    writeCloudApiKey('user-a', 'openai', '', dir)
    assert.equal(readStoredCloudKey('user-a', 'openai', dir), '')
    assert.equal(readStoredCloudKey('user-a', 'gemini', dir), 'AIza-secret-test-key-123')

    // Removing all user keys
    deleteUserCloudKeys('user-a', dir)
    assert.equal(readStoredCloudKey('user-a', 'gemini', dir), '')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Rotas HTTP de IA em nuvem: salvar chave, testar Gemini e streaming CloudOpenAI', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-cloud-http-'))
  const prevDataDir = process.env.DATA_DIR
  const prevGeminiEnv = process.env.GEMINI_API_KEY
  const prevFetch = globalThis.fetch

  process.env.DATA_DIR = dir
  delete process.env.GEMINI_API_KEY

  t.after(() => {
    globalThis.fetch = prevFetch
    if (prevDataDir === undefined) delete process.env.DATA_DIR
    else process.env.DATA_DIR = prevDataDir
    if (prevGeminiEnv === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = prevGeminiEnv
    rmSync(dir, { recursive: true, force: true })
  })

  // Mock upstream cloud fetch for Gemini & OpenAI
  let lastAuthHeader = ''
  let lastGoogKeyHeader = ''
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const headers = (init?.headers || {}) as Record<string, string>
    if (headers.authorization) lastAuthHeader = headers.authorization
    if (headers['x-goog-api-key']) lastGoogKeyHeader = headers['x-goog-api-key']

    if (url.startsWith('https://generativelanguage.googleapis.com/v1beta/models')) {
      return new Response(
        JSON.stringify({
          models: [
            { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }

    if (url === 'https://api.openai.com/v1/chat/completions') {
      const sse = [
        'data: {"choices":[{"delta":{"content":"Olá "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"do CatHub!"}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n'
      ].join('')
      return new Response(sse, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' }
      })
    }

    return new Response('Not found', { status: 404 })
  }) as typeof fetch

  // Directly test CloudOpenAIAdapter SSE streaming
  const uid = 'cloud-user-' + randomUUID()
  writeCloudApiKey(uid, 'openai', 'sk-live-mock-key')
  const adapter = new CloudOpenAIAdapter(uid)
  const chunks: string[] = []
  for await (const tok of adapter.generate(
    {
      mode: 'CLOUD',
      endpoint: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      consent: true,
      historyEnabled: false
    },
    {
      requestId: randomUUID(),
      messages: [{ role: 'user', content: 'Oi' }],
      action: 'chat',
      selection: '',
      language: 'português'
    },
    new AbortController().signal
  )) {
    chunks.push(tok)
  }
  assert.equal(chunks.join(''), 'Olá do CatHub!')
  assert.equal(lastAuthHeader, 'Bearer sk-live-mock-key')

  // Verify GeminiAdapter uses stored per-user key even without GEMINI_API_KEY env
  const { GeminiAdapter } = await import('./modules/ai/gemini.js')
  writeCloudApiKey(uid, 'gemini', 'AIza-local-user-key')
  const geminiModels = await new GeminiAdapter(uid).models(
    'https://generativelanguage.googleapis.com',
    new AbortController().signal
  )
  assert.equal(lastGoogKeyHeader, 'AIza-local-user-key')
  assert.deepEqual(
    geminiModels.map((m) => m.name),
    ['gemini-2.5-flash', 'gemini-2.5-pro']
  )

  deleteUserCloudKeys(uid)
})
