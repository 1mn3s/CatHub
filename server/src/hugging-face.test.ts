import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { HuggingFaceCatalog, normalizeDetails, hfReference, repositoryId, selectionInput } from './modules/runtime/hugging-face.js'
import { estimateHardware, hardwareProfile } from './modules/runtime/hardware.js'
import { supportsHuggingFace } from './modules/runtime/model-manager.js'

const repo = 'fixture/Tiny-Chat-GGUF', filename = 'Tiny-Q4_K_M.gguf', sha256 = 'a'.repeat(64), revision = 'b'.repeat(40)
const identifier = hfReference(repo, filename)
const metadata = (repository = repo): any => ({ id: repository, sha: revision, private: false, gated: false,
  pipeline_tag: 'text-generation', cardData: { license: 'apache-2.0' },
  gguf: { architecture: 'llama', chat_template: '{{ messages }}' },
  siblings: [{ rfilename: filename, size: 1024 ** 3, lfs: { sha256 } }] })
const selection = { repository: repo, revision, filename, sha256 }
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })

test('HF metadata recognizes only conservative single-file conversational GGUF candidates', () => {
  const valid = normalizeDetails(repo, metadata())
  assert.equal(valid.files[0].installable, true)
  assert.equal(valid.files[0].identifier, identifier)
  assert.equal(valid.files[0].quantization, 'Q4_K_M')
  for (const mutate of [
    (d: any) => { d.gated = 'auto' },
    (d: any) => { d.private = true },
    (d: any) => { d.cardData = {} },
    (d: any) => { d.cardData.license = '   ' },
    (d: any) => { d.gguf = {} },
    (d: any) => { d.pipeline_tag = 'text-to-image' },
    (d: any) => { d.gguf.architecture = 'flux' },
    (d: any) => { d.siblings.push({ rfilename: 'system' }) },
    (d: any) => { d.siblings[0].rfilename = 'Tiny-Q4_K_M-00001-of-00002.gguf' },
    (d: any) => { d.siblings[0].rfilename = 'sub/Tiny-Q4_K_M.gguf' },
    (d: any) => { d.siblings[0].rfilename = 'mmproj-Q4_K_M.gguf' },
    (d: any) => { d.siblings[0].rfilename = 'Tiny.gguf' },
    (d: any) => { d.siblings[0].lfs = {} }
  ]) {
    const data = metadata(); mutate(data)
    assert.equal(normalizeDetails(repo, data).files[0].installable, false)
  }
  const unknown = metadata(); delete unknown.siblings[0].size
  assert.equal(normalizeDetails(repo, unknown).files[0].size, null)
  assert.equal(normalizeDetails(repo, unknown).files[0].installable, true)
  const incompatible = metadata(); incompatible.siblings = [{ rfilename: 'model.safetensors' }, { rfilename: 'adapter.bin' }]
  assert.deepEqual(normalizeDetails(repo, incompatible).formats, ['safetensors', 'bin'])
  assert.equal(normalizeDetails(repo, incompatible).files.length, 0)
  assert.throws(() => normalizeDetails(repo, { ...metadata(), id: 'different/repo' }))
})
test('HF identifiers cannot introduce arbitrary hosts, traversal, redirects, credentials or extra files', () => {
  for (const value of ['http://127.0.0.1:1/a', 'hf.co/a/b', 'a/../b', 'a/b?token=secret', 'a/b%2fprivate', 'a/b#x', 'a/b@main', 'a//b'])
    assert.throws(() => repositoryId(value))
  for (const file of ['../model.gguf', 'a/b.gguf', 'https://evil/x.gguf', 'm.gguf?x', 'm.gguf#x', 'm;cmd.gguf'])
    assert.throws(() => hfReference(repo, file))
  assert.throws(() => selectionInput({ ...selection, url: 'http://evil' }))
  assert.throws(() => selectionInput({ ...selection, sha256: '' }))
  assert.equal(hfReference(repo, filename), identifier)
})
test('hardware is manual, bound to runtime host; download/disk/memory estimates remain distinct', () => {
  const endpoint = 'http://192.168.1.2:11434'
  assert.throws(() => hardwareProfile({ runtimeEndpoint: 'http://127.0.0.1:11434', ramGiB: 8 }, endpoint))
  assert.throws(() => hardwareProfile({ runtimeEndpoint: endpoint, vramGiB: -1 }, endpoint))
  const profile = hardwareProfile({ runtimeEndpoint: endpoint, ramGiB: 8, vramGiB: 4, freeDiskGiB: 8 }, endpoint)
  const result = estimateHardware(1024 ** 3, profile)
  assert.equal(result.classification, 'Provavelmente adequado')
  assert.notEqual(result.downloadBytes, result.estimatedMemoryBytes)
  assert.equal(estimateHardware(1024 ** 3, { runtimeEndpoint: endpoint, freeDiskGiB: 0 }).diskSufficient, false)
  assert.equal(estimateHardware(null, profile).classification, 'Compatibilidade desconhecida')
  assert.equal(estimateHardware(20 * 1024 ** 3, profile).classification, 'Provavelmente pesado')
  assert.equal(estimateHardware(1024 ** 3, { runtimeEndpoint: endpoint, ramGiB: 8 }).classification, 'Pode exigir RAM/offload')
  assert.equal(supportsHuggingFace('0.30.0'), true)
  for (const v of ['0.3.14', 'unknown', '0.30.0-rc1']) assert.equal(supportsHuggingFace(v), false)
})
test('HF requests use fixed official host, omit credentials, reject redirects; cache TTL and rate limit are bounded', async () => {
  let calls = 0, now = 0
  const service = new HuggingFaceCatalog(async (url, options) => {
    calls++
    assert.equal(new URL(String(url)).origin, 'https://huggingface.co')
    assert.equal(options?.redirect, 'error'); assert.equal(options?.credentials, 'omit')
    assert.deepEqual(options?.headers, { accept: 'application/json' })
    return json([{ id: repo }])
  }, 100, () => now)
  await service.search('u', 'https://evil.test/?x=1', undefined, AbortSignal.timeout(1000))
  await service.search('u', 'https://evil.test/?x=1', undefined, AbortSignal.timeout(1000))
  assert.equal(calls, 1)
  now = 60001
  await service.search('u', 'https://evil.test/?x=1', undefined, AbortSignal.timeout(1000))
  assert.equal(calls, 2)
  for (let i = 0; i < 19; i++) await service.search('u', 'cache', undefined, AbortSignal.timeout(1000))
  await assert.rejects(service.search('u', 'cache', undefined, AbortSignal.timeout(1000)), /Limite/)
  const excessive = new HuggingFaceCatalog(async () => new Response('x'.repeat(2000001)))
  await assert.rejects(excessive.search('u', 'tiny', undefined, AbortSignal.timeout(1000)), /2 MB/)
  for (const status of [302, 401, 403, 404, 500]) {
    const failed = new HuggingFaceCatalog(async () => new Response('PRIVATE TOKEN MUST NOT LEAK', { status }))
    await assert.rejects(failed.details('u', repo, AbortSignal.timeout(1000)), (e: any) => !/PRIVATE TOKEN/.test(e.message))
  }
})
test('HF network timeout/cancellation and changed commit/file selections fail closed', async () => {
  const service = new HuggingFaceCatalog(async (_url, options) => new Promise((_resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('network timeout')), 100)
    options?.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('secret network failure')) }, { once: true })
  }), 20)
  await assert.rejects(service.details('u', repo, AbortSignal.timeout(1000)), /timeout/)
  const controller = new AbortController(); controller.abort()
  await assert.rejects(service.details('v', repo, controller.signal))
  const changed = new HuggingFaceCatalog(async () => json({ ...metadata(), sha: 'c'.repeat(40) }))
  await assert.rejects(changed.verify('u', selection, AbortSignal.timeout(1000)), /mudou/)
  const missingQuant = new HuggingFaceCatalog(async () => json(metadata()))
  await assert.rejects(missingQuant.verify('u', { ...selection, filename: 'Tiny-Q8_0.gguf' }, AbortSignal.timeout(1000)), /mudou/)
})

test('Model Manager V2 API: OFF/isolation, explicit HF selection, shared Ollama pull/install/default/delete', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cat-hf-models-'))
  const originalFetch = globalThis.fetch
  let hfCalls = 0, runtimeCalls = 0, pulls = 0, behavior = 'ok', version = '0.30.0'
  let data = metadata(), lastPull: any
  const installed = new Map<string, number>()
  globalThis.fetch = async (url, options) => {
    const parsed = new URL(String(url))
    if (parsed.hostname !== 'huggingface.co') return originalFetch(url, options)
    hfCalls++
    assert.equal(parsed.origin, 'https://huggingface.co'); assert.equal(options?.redirect, 'error')
    if (parsed.pathname === '/api/models') return json([{ id: repo }])
    if (parsed.pathname.includes('missing')) return json({}, 404)
    return json(data)
  }
  const upstream = createServer(async (req, res) => {
    runtimeCalls++
    if (req.url === '/api/version') { res.end(JSON.stringify({ version })); return }
    if (req.url === '/api/ps') { res.end(JSON.stringify({ models: [] })); return }
    if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [...installed].map(([name, size]) => ({ name, size })) })); return }
    let body = ''; for await (const part of req) body += part
    const input = JSON.parse(body)
    if (req.url === '/api/pull') {
      pulls++; lastPull = input
      res.setHeader('content-type', 'application/x-ndjson')
      res.write(JSON.stringify({ status: 'pulling layer', digest: 'sha256:' + sha256, total: 1000, completed: 100 }) + '\n')
      if (behavior === 'slow') return
      installed.set(input.model, 1000)
      res.end(JSON.stringify({ status: 'success' }) + '\n'); return
    }
    if (req.url === '/api/delete') { installed.delete(input.model); res.end(); return }
    assert.fail('No inferencing or other runtime endpoints allowed in this fixture')
  })
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening')
  const endpoint = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`
  process.env.DATA_DIR = directory; process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'; process.env.CATSTUDY_AI_ENDPOINTS = endpoint
  process.env.CATSTUDY_AI_TIMEOUT_MS = '1000'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const { createSession } = await import('./modules/auth/repository.js')
  const app = createApp(); let cookie = ''
  const request = (path: string, method = 'POST', value?: unknown, auth = cookie, origin = 'http://localhost:5173') => app.request('/api/chat' + path,
    { method, headers: { ...(origin ? { origin } : {}), ...(auth ? { cookie: auth } : {}), 'content-type': 'application/json' },
      ...(value === undefined ? {} : { body: JSON.stringify(value) }) })
  const pullInput = () => ({ model: identifier, source: 'hugging-face', selection, networkConsent: true,
    licenseConfirmed: true, confirm: true, spaceConfirmed: true, requestId: randomUUID() })
  try {
    const setup = await app.request('/api/auth/setup', { method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'hf-owner', password: 'hf-fixture-password-123' }) })
    cookie = setup.headers.get('set-cookie')!.split(';')[0]
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other', 'hf-other', 'hash', 'date')
    const other = `lmsh_session=${createSession('other')}`
    await t.test('Chat OFF and unauthorized metadata/download requests never contact any upstream', async () => {
      assert.equal((await request('/models/hugging-face/search', 'POST', { query: 'tiny', networkConsent: true })).status, 409)
      assert.equal((await request('/models/pull', 'POST', pullInput())).status, 409)
      assert.equal(hfCalls, 0); assert.equal(runtimeCalls, 0)
      await request('/settings', 'PUT', { mode: 'LOCAL_SERVER', endpoint, model: '', consent: true, persistenceEnabled: false })
      assert.equal((await request('/models/hugging-face/search', 'POST', { query: 'tiny' })).status, 400)
      assert.equal((await request('/models/hugging-face/search', 'POST', { query: 'tiny', networkConsent: true }, cookie, '')).status, 403)
      assert.equal((await request('/models/pull', 'POST', pullInput(), other)).status, 409)
      assert.equal(hfCalls, 0)
    })
    await t.test('search/details return verified public file information without downloading weights', async () => {
      const search = await (await request('/models/hugging-face/search', 'POST', { query: 'fixture/Tiny', networkConsent: true })).json()
      assert.equal(search.models[0].repository, repo)
      const result = await (await request('/models/hugging-face/details', 'POST', { repository: repo, networkConsent: true,
        hardware: { runtimeEndpoint: endpoint, ramGiB: 8, freeDiskGiB: 8 } })).json()
      assert.equal(result.files[0].installable, true); assert.equal(result.files[0].estimate.diskSufficient, true)
      assert.equal(result.executionEndpoint, endpoint); assert.equal(pulls, 0)
      assert.equal((await request('/models/hugging-face/details', 'POST', { repository: 'missing/repo', networkConsent: true })).status, 404)
      assert.equal((await request('/models/hugging-face/details', 'POST', { repository: 'http://169.254.169.254/x', networkConsent: true })).status, 400)
    })
    await t.test('arbitrary HF names, hidden auxiliary files, gated/license changes, disk and old runtimes block before pull', async () => {
      assert.equal((await request('/models/pull', 'POST', { ...pullInput(), source: 'ollama' })).status, 400)
      assert.equal((await request('/models/pull', 'POST', { ...pullInput(), model: 'evil.test/a:b' })).status, 400)
      assert.equal((await request('/models/pull', 'POST', { ...pullInput(), licenseConfirmed: false })).status, 400)
      for (const mutate of [(d: any) => { d.gated = 'auto' }, (d: any) => { d.cardData = {} },
        (d: any) => { d.siblings.push({ rfilename: 'params' }) }, (d: any) => { d.sha = 'c'.repeat(40) }]) {
        data = metadata(); mutate(data)
        assert.match(await (await request('/models/pull', 'POST', pullInput())).text(), /"type":"error"/)
      }
      data = metadata()
      assert.match(await (await request('/models/pull', 'POST', { ...pullInput(), hardware: { runtimeEndpoint: endpoint, freeDiskGiB: 0 } })).text(), /insuficiente/)
      version = '0.3.14'
      assert.match(await (await request('/models/pull', 'POST', pullInput())).text(), /0.30.0/)
      version = '0.30.0'; assert.equal(pulls, 0)
    })
    await t.test('Ollama installs exact selected filename with progress; no inference or automatic default', async () => {
      const response = await request('/models/pull', 'POST', pullInput())
      const events = (await response.text()).trim().split('\n').map((line) => JSON.parse(line))
      assert.equal(events[0].type, 'progress'); assert.equal(events.at(-1).type, 'done')
      assert.deepEqual(lastPull, { model: identifier, stream: true })
      const result = await (await request('/models/runtime', 'GET')).json()
      assert.equal(result.models[0].origin, 'hugging-face'); assert.equal(result.models[0].executionEndpoint, endpoint)
      assert.equal((await (await request('/settings', 'GET')).json()).settings.model, '')
      assert.equal((await request('/models/default', 'PUT', { model: identifier })).status, 200)
      assert.equal((await (await app.request('/api/ai/settings', { headers: { cookie } })).json()).settings.mode, 'OFF')
      assert.equal((await request('/models', 'DELETE', { model: identifier, confirm: true })).status, 200)
      assert.equal(installed.size, 0)
    })
    await t.test('HF download is cancellable and scope revocation leaves Study OFF', async () => {
      behavior = 'slow'
      const input = pullInput(), response = await request('/models/pull', 'POST', input)
      const reader = response.body!.getReader(); await reader.read()
      assert.equal((await request('/models/pull', 'POST', pullInput())).status, 409)
      await request('/models/pull/cancel', 'POST', { requestId: input.requestId })
      let tail = ''; while (true) { const part = await reader.read(); if (part.done) break; tail += Buffer.from(part.value).toString() }
      assert.match(tail, /CANCELLED/)
      reader.releaseLock()
      assert.equal((await (await app.request('/api/ai/settings', { headers: { cookie } })).json()).settings.mode, 'OFF')
    })
  } finally {
    globalThis.fetch = originalFetch
    upstream.closeAllConnections(); await new Promise<void>((r) => upstream.close(() => r()))
    db.close()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-hf-models-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
