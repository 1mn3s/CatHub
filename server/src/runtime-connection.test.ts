import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import type { AppEnv } from './http/types.js'
import type { AISettings } from './modules/ai/types.js'
import { createModelManager } from './modules/runtime/model-manager.js'
import { RuntimeConnectionError } from './modules/runtime/connection.js'
import { modelRoutes } from './modules/runtime/routes.js'

test('Runtime diagnostics: named checks, safe causes, no inference, recovery and fresh install preflight', async (t) => {
  let mode = 'ok', calls = 0, pulls = 0
  const paths: string[] = []
  const server = createServer((req, res) => {
    calls++; paths.push(req.url!)
    if (mode === 'timeout') return
    if (mode === 'version-http' || (mode === 'tags-http' && req.url === '/api/tags')) {
      res.writeHead(503).end('SECRET BODY /private/path stack trace'); return
    }
    if (mode === 'redirect') { res.writeHead(302, { location: 'http://127.0.0.1:1/secret' }).end(); return }
    if (req.url === '/api/version') {
      if (mode === 'json') { res.end('SECRET invalid json'); return }
      res.end(JSON.stringify({ version: mode === 'old' ? '0.3.14' : mode === 'prerelease' ? '0.30.0-rc1' : '0.30.0' })); return
    }
    if (req.url === '/api/tags') {
      res.end(JSON.stringify({ models: mode === 'tags-invalid' ? [null] : [{ name: 'fixture:tiny', size: 1000 }] })); return
    }
    if (req.url === '/api/ps') {
      res.end(JSON.stringify({ models: mode === 'ps-invalid' ? [{ name: 'bad', size: 'wrong' }] : [] })); return
    }
    if (req.url === '/api/pull') { pulls++; res.end('{"status":"success"}\n'); return }
    assert.fail('Connection tests must not perform inference or other runtime operations')
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const endpoint = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const originalAllowlist = process.env.CATSTUDY_AI_ENDPOINTS, originalTimeout = process.env.CATSTUDY_AI_TIMEOUT_MS
  process.env.CATSTUDY_AI_ENDPOINTS = endpoint
  process.env.CATSTUDY_AI_TIMEOUT_MS = '100'
  let settings: AISettings = { mode: 'LOCAL_SERVER', endpoint, model: '', consent: true, historyEnabled: false }
  const manager = createModelManager('connection-fixture', { readSettings: () => settings, writeSettings: (_uid, v) => { settings = v } })
  const app = new Hono<AppEnv>()
  app.use('*', async (c, next) => { c.set('userId', 'fixture-owner'); await next() })
  app.route('/', modelRoutes(manager, () => ({})))
  const check = () => app.request('/models/runtime')
  async function failure(expectedCode: string, expectedPath: string | null) {
    const response = await check(), text = await response.text(), data = JSON.parse(text)
    assert.equal(response.status, 409)
    assert.equal(data.code, expectedCode); assert.equal(data.path, expectedPath)
    assert.doesNotMatch(text, /SECRET|private\/path|stack|127\.0\.0\.1/)
    if (expectedPath) assert.ok(data.error.includes(expectedPath))
    return data
  }
  try {
    await t.test('IA OFF and unauthorized endpoint fail before any network request', async () => {
      settings = { ...settings, mode: 'OFF' }
      await failure('AI_OFF', null); assert.equal(calls, 0)
      settings = { ...settings, mode: 'LOCAL_SERVER', endpoint: 'http://169.254.169.254:80' }
      await failure('ENDPOINT_UNAUTHORIZED', null); assert.equal(calls, 0)
      settings = { ...settings, endpoint }
    })
    await t.test('HTTP error identifies version, tags failure preserves its path; ps rejects invalid models', async () => {
      for (const [behavior, code, path] of [
        ['version-http', 'HTTP_ERROR', '/api/version'], ['tags-http', 'HTTP_ERROR', '/api/tags'],
        ['ps-invalid', 'INVALID_RESPONSE', '/api/ps'], ['tags-invalid', 'INVALID_RESPONSE', '/api/tags'],
        ['json', 'INVALID_RESPONSE', '/api/version'], ['prerelease', 'VERSION_INCOMPATIBLE', '/api/version'],
        ['redirect', 'UNAVAILABLE', '/api/version']
      ]) { mode = behavior; await failure(code, path) }
    })
    await t.test('timeout is explicit and bounded', async () => {
      mode = 'timeout'; await failure('TIMEOUT', '/api/version')
    })
    await t.test('success and recovery require all three checks; old HF baseline is a distinct warning', async () => {
      mode = 'ok'; paths.length = 0
      const data = await (await check()).json()
      assert.equal(data.connection, 'connected'); assert.equal(data.version, '0.30.0')
      assert.equal(data.models[0].name, 'fixture:tiny'); assert.equal(data.compatibility, null)
      assert.deepEqual(paths.sort(), ['/api/ps', '/api/tags', '/api/version'])
      mode = 'old'
      const old = await (await check()).json()
      assert.equal(old.connection, 'connected'); assert.equal(old.huggingFaceSupported, false)
      assert.equal(old.compatibility.code, 'VERSION_INCOMPATIBLE')
    })
    await t.test('installation rechecks live runtime and never calls pull when tags fail', async () => {
      mode = 'tags-http'
      const operation = manager.pull('fixture-owner', { model: 'fixture:tiny', requestId: randomUUID(), confirm: true, spaceConfirmed: true })
      try {
        await assert.rejects(async () => { for await (const _ of operation.output) { /* drain */ } },
          (error: unknown) => error instanceof RuntimeConnectionError && error.path === '/api/tags' && error.code === 'HTTP_ERROR')
      } finally { operation.dispose() }
      assert.equal(pulls, 0)
    })
    await t.test('unavailable service and refused port are distinct and never expose raw causes', async () => {
      const originalFetch = globalThis.fetch
      globalThis.fetch = async () => { throw new TypeError('SECRET network failure') }
      try { await failure('UNAVAILABLE', '/api/version') } finally { globalThis.fetch = originalFetch }
      // A never-used origin avoids a pooled socket closed by the fixture, which
      // correctly reports a generic disconnection rather than ECONNREFUSED.
      const reserved = createServer().listen(0, '127.0.0.1')
      await once(reserved, 'listening')
      const closedEndpoint = `http://127.0.0.1:${(reserved.address() as { port: number }).port}`
      await new Promise<void>((resolve) => reserved.close(() => resolve()))
      settings = { ...settings, endpoint: closedEndpoint }
      process.env.CATSTUDY_AI_ENDPOINTS = closedEndpoint
      await failure('CONNECTION_REFUSED', '/api/version')
    })
  } finally {
    server.closeAllConnections(); if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
    if (originalAllowlist === undefined) delete process.env.CATSTUDY_AI_ENDPOINTS; else process.env.CATSTUDY_AI_ENDPOINTS = originalAllowlist
    if (originalTimeout === undefined) delete process.env.CATSTUDY_AI_TIMEOUT_MS; else process.env.CATSTUDY_AI_TIMEOUT_MS = originalTimeout
  }
})
