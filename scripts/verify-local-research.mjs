import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'

const endpoint = process.env.CATHUB_TEST_OLLAMA || 'http://127.0.0.1:11434'
const model = process.env.CATHUB_TEST_MODEL || 'qwen3:0.6b'
const directory = mkdtempSync(join(tmpdir(), 'cathub-real-research-'))
process.env.DATA_DIR = directory
process.env.CATSTUDY_MODE = 'PERSONAL_LOCAL'
process.env.CATSTUDY_LOCAL_OWNER_ID = ''
process.env.HOST = '127.0.0.1'
process.env.CATSTUDY_AI_ENDPOINTS = endpoint
const originalFetch = globalThis.fetch
const { createApp } = await import('../server/dist/app.js')
const { db, closeDb } = await import('../server/dist/persistence/connection.js')
const service = await import('../server/dist/modules/ai/service.js')
let operation, timer
try {
  const tags = await (await originalFetch(endpoint + '/api/tags')).json()
  assert.ok(tags.models.some(item => item.name === model), `Model not installed: ${model}`)
  createApp()
  const uid = db.prepare('SELECT id FROM users LIMIT 1').get().id
  service.configure(uid, { mode: 'LOCAL_SERVER', endpoint, model, consent: true, historyEnabled: false })
  service.saveProfile(uid, { model, promptMode: 'unrestricted', numCtx: 4096, numPredict: 1024, think: false, temperature: 0.7 })
  globalThis.fetch = async (url, init) => String(url).startsWith(endpoint)
    ? originalFetch(url, init)
    : new Response('<a class="result__a" href="https://www.sqlite.org/whentouse.html">SQLite</a><div class="result__snippet">SQLite é um banco de dados embutido, adequado a armazenamento local.</div><a class="result__a" href="https://www.postgresql.org/about/">PostgreSQL</a><div class="result__snippet">PostgreSQL é um banco de dados cliente-servidor, com conexões concorrentes.</div>',
      { headers: { 'content-type': 'text/html' } })
  const started = Date.now()
  operation = service.start(uid, { requestId: randomUUID(), action: 'chat', selection: '', language: 'pt-BR',
    deepResearch: true, useWebSearch: true, useLibraryRag: true, promptModeOverride: 'unrestricted',
    messages: [{ role: 'user', content: 'Compare brevemente SQLite e PostgreSQL. Explique os usos de cada um em português, usando as fontes fornecidas.' }] })
  timer = setTimeout(() => operation.cancel(), 120000)
  let answer = '', sourceCount = 0
  const phases = []
  for await (const chunk of operation.output) {
    if (chunk.type === 'token') answer += chunk.text
    if (chunk.type === 'sources') sourceCount = chunk.sources.length
    if (chunk.type === 'status') phases.push(chunk.phase)
  }
  assert.ok(answer.trim().length > 100)
  assert.ok(sourceCount >= 2)
  const result = { model, realLocalModel: true, webSources: 'deterministic fixtures',
    sourceCount, answerCharacters: answer.length, durationMs: Date.now() - started, phases, completed: true }
  mkdirSync('artifacts/ai-research', { recursive: true })
  writeFileSync('artifacts/ai-research/ollama.json', JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result))
} finally {
  clearTimeout(timer)
  operation?.cancel(); operation?.dispose()
  globalThis.fetch = originalFetch
  closeDb()
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-real-research-'))
  rmSync(directory, { recursive: true, force: true })
}
