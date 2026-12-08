import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { OllamaAdapter } from './modules/ai/ollama.js'
import { OpenAICompatAdapter } from './modules/ai/openai-compat.js'
import { defaultModelProfile } from './modules/ai/types.js'

test('local streaming: thinking activity, explicit truncation and automatic research continuation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cathub-ai-streaming-'))
  let calls = 0
  let thinkingOnly = false, alwaysTruncate = false
  const payloads: Array<Record<string, any>> = []
  const upstream = createServer(async (req, res) => {
    if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'fixture:research', size: 1000 }] })); return }
    const body: Buffer[] = []
    for await (const chunk of req) body.push(Buffer.from(chunk))
    payloads.push(JSON.parse(Buffer.concat(body).toString()))
    calls++
    if (req.url === '/v1/chat/completions') {
      res.setHeader('content-type', 'text/event-stream')
      res.write('data: {"choices":[{"delta":{"reasoning_content":"private thinking"}}]}\n\n')
      res.write('data: {"choices":[{"delta":{"content":"partial SSE"}}]}\n\n')
      res.end('data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n')
      return
    }
    res.setHeader('content-type', 'application/x-ndjson')
    if (thinkingOnly) {
      let ticks = 0
      const interval = setInterval(() => {
        res.write(JSON.stringify({ message: { thinking: 'working' }, done: false }) + '\n')
        if (++ticks === 10) {
          clearInterval(interval)
          res.end(JSON.stringify({ message: { content: 'Resposta após raciocínio.' }, done: true }) + '\n')
        }
      }, 40)
      res.on('close', () => clearInterval(interval))
      return
    }
    res.write(JSON.stringify({ message: { thinking: 'private thinking' }, done: false }) + '\n')
    const continued = payloads.at(-1)!.messages.some((item: { content: string }) => item.content.includes('Continue exatamente'))
    res.end(JSON.stringify({ message: { content: continued ? 'Parte final.' : 'Primeira parte. ' },
      done: true, done_reason: continued && !alwaysTruncate ? 'stop' : 'length' }) + '\n')
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  const endpoint = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`
  const settings = { mode: 'LOCAL_SERVER' as const, endpoint, model: 'fixture:research', consent: true, historyEnabled: false }
  const input = { requestId: randomUUID(), action: 'chat' as const,
    selection: '', language: 'pt-BR',
    messages: [{ role: 'user' as const, content: 'Compare SQLite e PostgreSQL.' }] }
  const profile = { ...defaultModelProfile(), promptMode: 'unrestricted' as const, numCtx: 2048, numPredict: 128, temperature: 0.8 }
  try {
    for (const adapter of [new OllamaAdapter(), new OpenAICompatAdapter()]) {
      let activity = 0, text = ''
      await assert.rejects(async () => {
        for await (const token of adapter.generate(settings, input, new AbortController().signal,
          { profile, sources: [], onActivity: () => activity++ })) text += token
      }, (error: any) => error.code === 'TRUNCATED')
      assert.ok(activity >= 2)
      assert.ok(text.includes('parte') || text.includes('SSE'))
      assert.equal(text.includes('private thinking'), false)
    }
    process.env.DATA_DIR = directory
    process.env.CATSTUDY_MODE = 'PERSONAL_LOCAL'
    process.env.CATSTUDY_LOCAL_OWNER_ID = ''
    process.env.HOST = '127.0.0.1'
    process.env.CATSTUDY_AI_ENDPOINTS = endpoint
    const { createApp } = await import('./app.js')
    const app = createApp()
    void app
    const { db } = await import('./persistence/connection.js')
    const userId = (db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string }).id
    const service = await import('./modules/ai/service.js')
    const { closeDb } = await import('./persistence/connection.js')
    const originalFetch = globalThis.fetch
    try {
      service.configure(userId, settings)
      service.saveProfile(userId, { model: settings.model, ...profile })
      // Public search results/articles are fixtures; model transport uses real HTTP.
      globalThis.fetch = (async (url: any, init?: RequestInit) => String(url).startsWith(endpoint)
        ? originalFetch(url, init)
        : new Response('<a class="result__a" href="https://example.org/sqlite">SQLite</a><div class="result__snippet">SQLite é um banco embutido.</div><a class="result__a" href="https://example.org/postgres">PostgreSQL</a><div class="result__snippet">PostgreSQL atende conexões em servidor.</div>',
          { headers: { 'content-type': 'text/html' } })) as typeof fetch
      const startCalls = calls
      const op = service.start(userId, { ...input, deepResearch: true, useWebSearch: true, useLibraryRag: true }, { fetchFn: globalThis.fetch })
      const chunks = []
      for await (const chunk of op.output) chunks.push(chunk)
      assert.ok(chunks.filter(chunk => chunk.type === 'token').map(chunk => chunk.text).join('').startsWith('Primeira parte. Parte final.'))
      assert.ok(chunks.some(chunk => chunk.type === 'status' && chunk.phase === 'continuing'))
      assert.equal(calls - startCalls, 2, 'Only explicit truncation causes another local model request')
      for (const payload of payloads.slice(-2)) {
        assert.equal(payload.options.num_ctx, 2048)
        assert.equal(payload.options.temperature, 0.8)
      }
      process.env.CATSTUDY_AI_TIMEOUT_MS = '200'
      thinkingOnly = true
      const thinking = service.start(userId, { ...input, requestId: randomUUID() })
      let thinkingAnswer = ''
      for await (const chunk of thinking.output) if (chunk.type === 'token') thinkingAnswer += chunk.text
      assert.equal(thinkingAnswer, 'Resposta após raciocínio.', 'Reasoning activity must keep the provider watchdog alive')
      thinkingOnly = false
      process.env.CATSTUDY_AI_TIMEOUT_MS = '3000'
      alwaysTruncate = true
      const beforeLimit = calls
      const limited = service.start(userId, { ...input, requestId: randomUUID() })
      await assert.rejects(async () => { for await (const _chunk of limited.output) { /* drain */ } },
        (error: any) => error.code === 'TRUNCATED')
      assert.equal(calls - beforeLimit, 3, 'Continuation is bounded and cannot loop indefinitely')
      const next = service.start(userId, { ...input, requestId: randomUUID() })
      next.cancel(); next.dispose()
    } finally { globalThis.fetch = originalFetch; closeDb() }
  } finally {
    upstream.closeAllConnections()
    await new Promise<void>(resolve => upstream.close(() => resolve()))
    rmSync(directory, { recursive: true, force: true })
  }
})
