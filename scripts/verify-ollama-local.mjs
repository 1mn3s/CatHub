// Read-only runtime/metadata checks by default. --infer requires explicit user
// approval; never downloads/deletes weights or starts/stops the Ollama service.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const infer = process.argv.includes('--infer'), endpoint = 'http://127.0.0.1:11434', model = 'qwen3:0.6b'
const directory = mkdtempSync(join(tmpdir(), 'cat-rc1-ollama-'))
const reserved = createServer().listen(0, '127.0.0.1'); await once(reserved, 'listening')
const port = reserved.address().port; await new Promise((r) => reserved.close(r))
const base = `http://127.0.0.1:${port}`
let server, browser, logs = ''
const evidence = { at: new Date().toISOString(), platform: process.platform, endpoint, checks: [], inference: 'not authorized/not requested' }
const api = async (path, method = 'GET', body) => {
  const response = await fetch(base + '/api' + path, { method, signal: AbortSignal.timeout(120000),
    headers: { origin: base, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  assert.ok(response.ok, `${path}: ${response.status}`); return response.json()
}
async function stop() {
  if (server && server.exitCode === null) { const ended = once(server, 'exit'); server.kill(); await ended }
}
async function start(localOnly = false) {
  const preload = join(directory, 'local-only.mjs')
  if (localOnly) writeFileSync(preload, `const original = globalThis.fetch;
globalThis.fetch = (url, init) => {
 const parsed = new URL(String(url));
 if (parsed.hostname !== '127.0.0.1') throw Error('External network blocked by local-only test');
 return original(url, init);
};`, 'utf8')
  server = spawn(process.execPath, [...(localOnly ? ['--import', pathToFileURL(preload).href] : []), 'server/dist/index.js'], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, DATA_DIR: directory,
      HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base, CATSTUDY_MODE: 'PERSONAL_LOCAL',
      CATSTUDY_LOCAL_OWNER_ID: '', CATSTUDY_AI_ENDPOINTS: endpoint, CATSTUDY_AI_TIMEOUT_MS: '120000' } })
  server.stdout.on('data', (v) => { logs += v }); server.stderr.on('data', (v) => { logs += v })
  let ready = false
  for (let i = 0; i < 100; i++) {
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    if (server.exitCode !== null) throw Error(logs)
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(ready)
}
async function generate(id, content, cancel = false) {
  const requestId = randomUUID()
  const response = await fetch(base + `/api/chat/conversations/${id}/generate`, { method: 'POST',
    signal: AbortSignal.timeout(120000), headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ requestId, content, consent: true }) })
  assert.ok(response.ok)
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let text = '', cancelled = false
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break
      text += decoder.decode(part.value, { stream: true })
      if (cancel && !cancelled && text.includes('"type":"token"')) {
        await api(`/chat/conversations/${id}/cancel`, 'POST', { requestId }); cancelled = true
      }
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
  if (cancel) { assert.ok(cancelled); assert.match(text, /"code":"CANCELLED"/) }
  else { assert.match(text, /"type":"done"/); assert.doesNotMatch(text, /"type":"error"/) }
  return { completed: !cancel, cancelled, bytes: Buffer.byteLength(text) }
}
try {
  const direct = {}
  for (const path of ['/api/version', '/api/tags', '/api/ps']) {
    const response = await fetch(endpoint + path, { redirect: 'error', signal: AbortSignal.timeout(10000) })
    assert.ok(response.ok); direct[path] = await response.json()
    evidence.checks.push({ path, status: response.status })
  }
  assert.equal(direct['/api/version'].version, '0.40.16')
  evidence.version = direct['/api/version'].version
  const installed = direct['/api/tags'].models.find((m) => m.name === model && !m.remote_host && !m.remote_model)
  evidence.installedModel = installed ? { name: model, size: installed.size } : null
  if (infer) assert.ok(installed, 'Approved model must already exist; this script never downloads weights')
  await start()
  await api('/chat/settings', 'PUT', { mode: 'LOCAL_SERVER', endpoint, model: '', consent: true, persistenceEnabled: false })
  const runtime = await api('/chat/models/runtime')
  assert.equal(runtime.endpoint, endpoint); assert.equal(runtime.version, evidence.version)
  assert.deepEqual(runtime.models.map((m) => m.name), direct['/api/tags'].models.filter((m) => !m.remote_host && !m.remote_model && !/cloud/i.test(m.name)).map((m) => m.name))
  evidence.hubUsesSameRuntime = true
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(20000)
  await page.goto(base)
  await page.getByRole('button', { name: 'Configurações', exact: true }).last().click()
  const settings = page.getByRole('dialog', { name: 'Configurações e dados', exact: true })
  await settings.getByRole('button', { name: 'Cat Chat · Modelos', exact: true }).click()
  const manager = page.getByRole('dialog', { name: 'Cat Chat · Modelos', exact: true })
  await manager.getByText('Não verificado', { exact: true }).waitFor()
  assert.equal(await manager.locator('.models-status-pill.is-online').count(), 0)
  await manager.getByRole('button', { name: 'Verificar runtime', exact: true }).click()
  await manager.getByText('Conectado', { exact: true }).waitFor()
  await manager.getByText(`Ollama ${evidence.version} disponível em ${endpoint}.`, { exact: true }).waitFor()
  await manager.getByRole('button', { name: 'Hugging Face', exact: true }).click()
  await manager.getByLabel('Autorizo consultas de metadados públicos', { exact: false }).check()
  await manager.getByLabel('Pesquisar Hugging Face', { exact: true }).fill('Hermes-3-Llama-3.2-3B-GGUF')
  await manager.getByLabel('Autor Hugging Face', { exact: true }).fill('bartowski')
  await manager.getByRole('button', { name: 'Pesquisar no Hugging Face', exact: true }).click()
  await manager.getByRole('button', { name: 'Detalhes de bartowski/Hermes-3-Llama-3.2-3B-GGUF', exact: true }).click()
  await manager.getByLabel('Arquivo GGUF', { exact: true }).selectOption('Hermes-3-Llama-3.2-3B-Q4_K_M.gguf')
  await manager.getByText('llama3', { exact: true }).first().waitFor()
  evidence.hfPublicMetadata = 'Hermes 3 Q4_K_M found, no download'
  mkdirSync('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/rc1-real-ollama.png', fullPage: true })
  await browser.close(); browser = undefined
  if (infer) {
    await api('/chat/settings', 'PUT', { mode: 'LOCAL_SERVER', endpoint, model, consent: true, persistenceEnabled: true })
    const { conversation } = await api('/chat/conversations', 'POST', { title: 'RC1 authorized local runtime fixture', model, storage: 'persistent' })
    evidence.shortInference = await generate(conversation.id, 'Responda somente OK.')
    evidence.cancellation = await generate(conversation.id, 'Escreva uma lista de 200 itens numerados explicando matemática.', true)
    evidence.retry = await generate(conversation.id, 'Responda somente OK novamente.')
    const before = await api(`/chat/conversations/${conversation.id}/messages`)
    await stop(); await start(true)
    const after = await api(`/chat/conversations/${conversation.id}/messages`)
    assert.deepEqual(after, before)
    evidence.hubRestartPreservesHistory = true
    evidence.localOnlyInference = await generate(conversation.id, 'Responda somente OK sem precisar de fontes externas.')
    evidence.inference = 'authorized existing local weights, cancel/retry, Hub restart and Hub external-fetch blockade passed'
    evidence.offlineLimit = 'No OS/router disconnection; Ollama process traffic not intercepted. Hub upstream fetch restricted to loopback for last test.'
  }
  writeFileSync('artifacts/rc1-ollama-evidence.json', JSON.stringify(evidence, null, 2) + '\n')
  console.log(JSON.stringify(evidence))
} finally {
  await browser?.close(); await stop()
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-rc1-ollama-'))
  rmSync(directory, { recursive: true, force: true })
}
