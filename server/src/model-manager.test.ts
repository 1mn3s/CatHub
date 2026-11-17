import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

test('Model manager: privacy, lifecycle, progress, cancel, runtime errors and consent revocation', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-model-test-'))
  let behavior = 'ok',
    calls = 0,
    pulls = 0,
    deletes = 0,
    closed = 0
  const installed = new Map([['fixture:tiny', 1000]])
  let running: string[] = []
  let releaseTags: (() => void) | undefined
  const digest = 'sha256:' + 'a'.repeat(64)
  const upstream = createServer(async (req, res) => {
    calls++
    if (behavior === 'timeout') return
    if (behavior === 'redirect') {
      res.writeHead(302, { location: 'http://127.0.0.1:1/private' }).end()
      return
    }
    if (behavior === 'http') {
      res.writeHead(500).end('SECRET-RUNTIME-ERROR')
      return
    }
    if (req.url === '/api/tags') {
      if (behavior === 'hold-tags') {
        releaseTags = () =>
          res.end(
            JSON.stringify({ models: [...installed].map(([name, size]) => ({ name, size })) })
          )
        return
      }
      res.end(JSON.stringify({ models: [...installed].map(([name, size]) => ({ name, size })) }))
      return
    }
    if (req.url === '/api/version') {
      res.end(JSON.stringify({ version: 'fixture-1' }))
      return
    }
    if (req.url === '/api/ps') {
      res.end(JSON.stringify({ models: running.map((name) => ({ name, size: 1000 })) }))
      return
    }
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text)
    if (req.url === '/api/pull') {
      pulls++
      assert.equal(req.method, 'POST')
      assert.deepEqual(Object.keys(body).sort(), ['model', 'stream'])
      assert.equal(body.stream, true)
      res.on('close', () => {
        closed++
      })
      res.setHeader('content-type', 'application/x-ndjson')
      res.write(
        JSON.stringify({ status: 'pulling layer', digest, total: 1000, completed: 250 }) + '\n'
      )
      if (behavior === 'slow') return
      if (behavior === 'disconnect') {
        res.end()
        return
      }
      if (behavior === 'error') {
        res.end(JSON.stringify({ error: 'SECRET-RUNTIME-ERROR' }) + '\n')
        return
      }
      if (behavior === 'bad-bytes') {
        res.end(JSON.stringify({ status: 'pulling', digest, total: 10, completed: -1 }) + '\n')
        return
      }
      installed.set(body.model, 1000)
      res.write(
        JSON.stringify({ status: 'pulling layer', digest, total: 1000, completed: 1000 }) + '\n'
      )
      res.end(JSON.stringify({ status: 'success' }) + '\n')
      return
    }
    if (req.url === '/api/delete') {
      assert.equal(req.method, 'DELETE')
      deletes++
      installed.delete(body.model)
      res.end()
      return
    }
    res.writeHead(404).end()
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  const endpoint = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.CATSTUDY_AI_ENDPOINTS = endpoint
  process.env.CATSTUDY_AI_TIMEOUT_MS = '300'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const { createSession } = await import('./modules/auth/repository.js')
  const app = createApp()
  let cookie = ''
  const request = (
    path: string,
    method = 'GET',
    data?: unknown,
    auth = cookie,
    origin = 'http://localhost:5173',
    scope = 'ai'
  ) =>
    app.request('/api/' + scope + path, {
      method,
      headers: {
        ...(origin ? { origin } : {}),
        ...(auth ? { cookie: auth } : {}),
        'content-type': 'application/json'
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {})
    })
  const pullInput = (model = 'qwen3:0.6b') => ({
    model,
    requestId: randomUUID(),
    confirm: true,
    spaceConfirmed: true
  })
  const local = { mode: 'LOCAL_SERVER', endpoint, model: '', consent: true, historyEnabled: false }
  const off = () => request('/settings', 'PUT', { mode: 'OFF' })
  try {
    const setup = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'models', password: 'models-test-password-123' })
    })
    cookie = setup.headers.get('set-cookie')!.split(';')[0]
    const owner = (await setup.json()).user.id
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other', 'other', 'hash', 'date')
    const otherCookie = `lmsh_session=${createSession('other')}`
    await t.test(
      'OFF and unauthenticated never contact runtime; catalog is local metadata',
      async () => {
        for (const [path, method, data] of [
          ['/models/runtime', 'GET', undefined],
          ['/models/pull', 'POST', pullInput()],
          ['/models', 'DELETE', { model: 'fixture:tiny', confirm: true }],
          ['/models/default', 'PUT', { model: 'fixture:tiny' }]
        ] as const) {
          assert.equal((await request(path, method, data, '')).status, 401)
          assert.equal((await request(path, method, data)).status, 409)
        }
        const catalog = await (await request('/models/catalog?q=0.6')).json()
        assert.equal(catalog.models.length, 1)
        assert.match(catalog.models[0].source, /^https:\/\/ollama.com\/library\//)
        assert.equal(calls, 0)
      }
    )
    await t.test(
      'Explicit activation, origin and official identifiers are enforced before download',
      async () => {
        assert.equal((await request('/settings', 'PUT', { ...local, consent: false })).status, 400)
        await request('/settings', 'PUT', local)
        assert.equal((await request('/models/pull', 'POST', pullInput(), cookie, '')).status, 403)
        assert.equal(
          (await request('/models/pull', 'POST', pullInput(), cookie, 'https://evil.test')).status,
          403
        )
        for (const model of [
          'https://evil.test/a',
          'registry.evil/a',
          '../secret',
          'qwen:cloud',
          'model;whoami'
        ])
          assert.equal((await request('/models/pull', 'POST', pullInput(model))).status, 400)
        assert.equal(
          (await request('/models/pull', 'POST', { ...pullInput(), confirm: false })).status,
          400
        )
        assert.equal(
          (await request('/models/pull', 'POST', { ...pullInput(), spaceConfirmed: false })).status,
          400
        )
        assert.equal(pulls, 0)
      }
    )
    await t.test(
      'Runtime detection and pull byte progress, default selection and confirmed deletion',
      async () => {
        const state = await (await request('/models/runtime')).json()
        assert.equal(state.endpoint, endpoint)
        assert.equal(state.version, 'fixture-1')
        const response = await request('/models/pull', 'POST', pullInput())
        const events = (await response.text())
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
        assert.equal(events[0].completed, 250)
        assert.equal(events[0].percent, 25)
        assert.equal(events.at(-1).type, 'done')
        const chosen = await request('/models/default', 'PUT', { model: 'qwen3:0.6b' })
        assert.equal((await chosen.json()).settings.model, 'qwen3:0.6b')
        assert.equal(
          (await request('/models/default', 'PUT', { model: 'missing:tag' })).status,
          400
        )
        assert.equal((await request('/models', 'DELETE', { model: 'qwen3:0.6b' })).status, 400)
        running = ['qwen3:0.6b']
        assert.equal(
          (await (await request('/models/runtime')).json()).running[0].name,
          'qwen3:0.6b'
        )
        assert.equal(
          (await request('/models', 'DELETE', { model: 'qwen3:0.6b', confirm: true })).status,
          409
        )
        running = []
        assert.equal(
          (await request('/models', 'DELETE', { model: 'qwen3:0.6b', confirm: true })).status,
          200
        )
        assert.equal((await (await request('/settings')).json()).settings.model, '')
        assert.equal(deletes, 1)
      }
    )
    await t.test(
      'Failures, disconnect, malformed progress, timeouts and redirects are bounded and safe',
      async () => {
        for (const mode of ['error', 'disconnect', 'bad-bytes', 'slow', 'http', 'redirect']) {
          behavior = mode
          const response = await request('/models/pull', 'POST', pullInput())
          const text = await response.text()
          assert.match(text, /"type":"error"/)
          assert.doesNotMatch(text, /"type":"done"|SECRET-RUNTIME-ERROR/)
        }
        behavior = 'timeout'
        assert.equal((await request('/models/runtime')).status, 409)
        behavior = 'ok'
      }
    )
    await t.test('A delayed default selection cannot re-enable AI after OFF', async () => {
      behavior = 'hold-tags'
      const choosing = request('/models/default', 'PUT', { model: 'fixture:tiny' })
      for (let i = 0; i < 100 && !releaseTags; i++)
        await new Promise((resolve) => setTimeout(resolve, 1))
      assert.ok(releaseTags)
      await off()
      releaseTags()
      assert.equal((await choosing).status, 409)
      assert.equal((await (await request('/settings')).json()).settings.mode, 'OFF')
      behavior = 'ok'
      await request('/settings', 'PUT', local)
    })
    await t.test(
      'Cancel is isolated by owner, revocation stops downloads, retry uses same model safely',
      async () => {
        behavior = 'slow'
        const data = pullInput(),
          response = await request('/models/pull', 'POST', data)
        const reader = response.body!.getReader()
        await reader.read()
        assert.equal((await request('/models/pull', 'POST', pullInput())).status, 409)
        assert.equal(
          (await request('/models', 'DELETE', { model: 'fixture:tiny', confirm: true })).status,
          409
        )
        await request('/models/pull/cancel', 'POST', { requestId: data.requestId }, otherCookie)
        assert.equal((await request('/models/pull', 'POST', pullInput())).status, 409)
        await request('/models/pull/cancel', 'POST', { requestId: data.requestId })
        let remaining = ''
        while (true) {
          const chunk = await reader.read()
          if (chunk.done) break
          remaining += Buffer.from(chunk.value).toString('utf8')
        }
        assert.match(remaining, /CANCELLED/)
        reader.releaseLock()
        behavior = 'ok'
        assert.match(
          await (await request('/models/pull', 'POST', pullInput())).text(),
          /"type":"done"/
        )
        behavior = 'slow'
        const next = await request('/models/pull', 'POST', pullInput())
        const nextReader = next.body!.getReader()
        await nextReader.read()
        await off()
        let tail = ''
        while (true) {
          const chunk = await nextReader.read()
          if (chunk.done) break
          tail += Buffer.from(chunk.value).toString('utf8')
        }
        assert.match(tail, /CANCELLED/)
        nextReader.releaseLock()
        const before = calls
        assert.equal((await request('/models/runtime')).status, 409)
        assert.equal(calls, before)
        assert.ok(closed > 0)
        assert.equal(
          (
            db.prepare('SELECT COUNT(*) n FROM ai_history WHERE user_id=?').get(owner) as {
              n: number
            }
          ).n,
          0
        )
      }
    )
    const chatRequest = (path: string, method = 'GET', data?: unknown, auth = cookie, origin = 'http://localhost:5173') =>
      request(path, method, data, auth, origin, 'chat')
    const chatLocal = { mode: 'LOCAL_SERVER', endpoint, model: '', consent: true, persistenceEnabled: true }
    await t.test('Both OFF deny management without runtime calls; module grants are independent', async () => {
      behavior = 'ok'
      await off(); await chatRequest('/settings', 'PUT', { mode: 'OFF', persistenceEnabled: false })
      const before = calls
      assert.equal((await chatRequest('/models/runtime')).status, 409)
      assert.equal((await request('/models/runtime')).status, 409)
      assert.equal(calls, before)
      await request('/settings', 'PUT', local)
      assert.equal((await request('/models/runtime')).status, 200)
      assert.equal((await chatRequest('/models/runtime')).status, 409)
      await off(); await chatRequest('/settings', 'PUT', chatLocal)
      assert.equal((await request('/models/runtime')).status, 409)
      assert.equal((await chatRequest('/models/runtime')).status, 200)
      assert.equal((await (await request('/settings')).json()).settings.mode, 'OFF')
      assert.equal((await (await chatRequest('/settings')).json()).settings.consent, true)
    })
    await t.test('Chat manages models with Study OFF, requires explicit grants and preserves owner isolation', async () => {
      assert.equal((await chatRequest('/models/pull', 'POST', pullInput(), cookie, '')).status, 403)
      assert.equal((await chatRequest('/models/pull', 'POST', pullInput(), otherCookie)).status, 409)
      assert.equal((await chatRequest('/models/pull', 'POST', { ...pullInput(), confirm: false })).status, 400)
      assert.match(await (await chatRequest('/models/pull', 'POST', pullInput('qwen3:0.6b'))).text(), /"type":"done"/)
      assert.equal((await chatRequest('/models/default', 'PUT', { model: 'qwen3:0.6b' })).status, 200)
      assert.equal((await (await request('/settings')).json()).settings.model, '')
      assert.equal((await (await chatRequest('/settings')).json()).settings.model, 'qwen3:0.6b')
      assert.equal((await chatRequest('/models', 'DELETE', { model: 'qwen3:0.6b', confirm: true })).status, 200)
      assert.equal((await (await chatRequest('/settings')).json()).settings.model, '')
      assert.equal((await (await chatRequest('/settings')).json()).settings.persistenceEnabled, true)
    })
    await t.test('Different authorized endpoints keep settings separate; no cross-module activation', async () => {
      const otherEndpoint = 'http://127.0.0.1:1'
      process.env.CATSTUDY_AI_ENDPOINTS = endpoint + ',' + otherEndpoint
      await request('/settings', 'PUT', { ...local, endpoint: otherEndpoint, model: 'study:model' })
      await chatRequest('/settings', 'PUT', { ...chatLocal, model: 'fixture:tiny' })
      assert.equal((await (await request('/settings')).json()).settings.endpoint, otherEndpoint)
      assert.equal((await (await chatRequest('/settings')).json()).settings.endpoint, endpoint)
      assert.equal((await chatRequest('/models/runtime')).status, 200)
      assert.equal((await request('/models/runtime')).status, 409)
      assert.equal((await (await request('/settings')).json()).settings.model, 'study:model')
      process.env.CATSTUDY_AI_ENDPOINTS = endpoint
      await request('/settings', 'PUT', local)
    })
    await t.test('A shared runtime locks both modules; only authorizing owner/scope revocation cancels its download', async () => {
      behavior = 'slow'
      const data = pullInput(), response = await chatRequest('/models/pull', 'POST', data)
      const reader = response.body!.getReader(); await reader.read()
      assert.equal((await request('/models/pull', 'POST', pullInput())).status, 409)
      await request('/models/pull/cancel', 'POST', { requestId: data.requestId })
      await chatRequest('/models/pull/cancel', 'POST', { requestId: data.requestId }, otherCookie)
      await off()
      assert.equal((await chatRequest('/models/pull', 'POST', pullInput())).status, 409)
      await chatRequest('/settings', 'PUT', { mode: 'OFF', persistenceEnabled: true })
      let tail = ''
      while (true) { const chunk = await reader.read(); if (chunk.done) break; tail += Buffer.from(chunk.value).toString() }
      assert.match(tail, /CANCELLED/)
      reader.releaseLock()
      const before = calls
      assert.equal((await chatRequest('/models/runtime')).status, 409)
      assert.equal(calls, before)
      assert.equal((await (await request('/settings')).json()).settings.mode, 'OFF')
      behavior = 'ok'
    })
  } finally {
    upstream.closeAllConnections()
    await new Promise<void>((resolve) => upstream.close(() => resolve()))
    db.close()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-model-test-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
