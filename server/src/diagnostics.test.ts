import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'cathub-diag-'))
process.env.DATA_DIR = dir
process.env.CATSTUDY_MODE = 'AUTHENTICATED'
process.env.HOST = '127.0.0.1'
process.env.PORT = '8787'
process.env.PUBLIC_ORIGIN = 'http://localhost:8787'

const { createApp } = await import('./app.js')
const { closeDb } = await import('./persistence/connection.js')
const { writeLog, getLogFilePath, readRecentLogs } = await import('./diagnostics/logger.js')

test.after(() => {
  closeDb()
  rmSync(dir, { recursive: true, force: true })
})

test('diagnostics logger writes structured entries, redacts secrets, and exposes /api/diagnostics endpoints', async () => {
  writeLog('ERROR', 'ai.chat', 'Falha de teste na IA', {
    model: 'qwen2.5:7b',
    apiKey: 'super-secret-value',
    authorization: 'Bearer abc123'
  })

  const logPath = getLogFilePath(dir)
  const raw = readFileSync(logPath, 'utf8')
  assert.match(raw, /\[ERROR\] \[ai\.chat\] Falha de teste na IA/)
  assert.match(raw, /qwen2\.5:7b/)
  assert.doesNotMatch(raw, /super-secret-value/)
  assert.doesNotMatch(raw, /Bearer abc123/)
  assert.match(raw, /\[REDACTED\]/)

  const app = createApp()
  const base = 'http://localhost:8787'

  const reg = await app.request(`${base}/api/auth/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ username: 'diaguser', password: 'StrongDiagPassword!2026' })
  })
  assert.equal(reg.status, 201)
  const cookie = reg.headers.get('set-cookie')?.split(';')[0] || ''
  assert.ok(cookie)

  const postRes = await app.request(`${base}/api/diagnostics/client-log`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: base,
      cookie
    },
    body: JSON.stringify({
      level: 'ERROR',
      scope: 'react.boundary',
      message: 'TypeError: Cannot read properties of undefined',
      route: '#/chat',
      stack: 'Error: boom\n at ChatWorkspace'
    })
  })
  assert.equal(postRes.status, 200)
  const postJson = (await postRes.json()) as { ok: boolean; logPath: string }
  assert.equal(postJson.ok, true)
  assert.equal(postJson.logPath, logPath)

  const getRes = await app.request(`${base}/api/diagnostics/logs?lines=50`, {
    headers: { cookie }
  })
  assert.equal(getRes.status, 200)
  const getJson = (await getRes.json()) as { ok: boolean; content: string; totalLines: number }
  assert.equal(getJson.ok, true)
  assert.match(getJson.content, /\[client\.react\.boundary\]/)
  assert.match(getJson.content, /Cannot read properties of undefined/)

  const dlRes = await app.request(`${base}/api/diagnostics/logs?download=1`, {
    headers: { cookie }
  })
  assert.equal(dlRes.status, 200)
  assert.match(dlRes.headers.get('content-disposition') || '', /cathub-debug\.log/)

  const recent = readRecentLogs(10, dir)
  assert.ok(recent.sizeBytes > 0)
})
