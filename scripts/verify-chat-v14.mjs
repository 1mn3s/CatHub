import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

// Fixtures verify transport, never factual model quality. --real uses existing weights only.
const real = process.argv.includes('--real'), directory = mkdtempSync(join(tmpdir(), 'cat-v14-browser-'))
const requests = [], rawAnswers = []
let unavailable = false
const fixtureAnswer = 'A afirmação anterior estava errada. O alemão é uma língua germânica da família indo-europeia, não deriva do árabe.'
const fixture = createServer(async (req, res) => {
  let raw = ''; for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : undefined
  if (req.url === '/api/chat') requests.push(body)
  if (real) {
    const response = await fetch('http://127.0.0.1:11434' + req.url, { method: req.method, ...(raw ? { body: raw } : {}), headers: { 'content-type': 'application/json' } })
    res.statusCode = response.status
    res.setHeader('content-type', response.headers.get('content-type') || 'application/json')
    let text = ''; const decoder = new TextDecoder()
    for await (const chunk of response.body) { text += decoder.decode(chunk, { stream: true }); res.write(chunk) }
    text += decoder.decode()
    if (req.url === '/api/chat') rawAnswers.push(text.split('\n').filter(Boolean).map((line) => JSON.parse(line).message?.content || '').join(''))
    res.end(); return
  }
  if (req.url === '/api/version') { res.statusCode = unavailable ? 503 : 200; res.end(JSON.stringify({ version: '0.40.16' })); return }
  if (req.url === '/api/tags') { res.end(JSON.stringify({ models: ['fixture:a', 'fixture:b'].map((name) => ({ name, size: 500000000 })) })); return }
  if (req.url === '/api/ps') { res.end('{"models":[]}'); return }
  if (req.url === '/api/show') { res.end(JSON.stringify({ thinking: { values: [false, true] }, model_info: { 'general.architecture': 'llama', 'llama.context_length': 16384 } })); return }
  assert.equal(req.url, '/api/chat')
  rawAnswers.push(fixtureAnswer)
  res.setHeader('content-type', 'application/x-ndjson')
  res.write(JSON.stringify({ message: { thinking: 'INTERNAL_TRACE', content: '' }, done: false }) + '\n')
  res.end(JSON.stringify({ message: { content: fixtureAnswer }, done: true }) + '\n')
})
fixture.listen(0, '127.0.0.1'); await once(fixture, 'listening')
const endpoint = `http://127.0.0.1:${fixture.address().port}`, model = real ? 'qwen3:0.6b' : 'fixture:a'
const reserved = createServer().listen(0, '127.0.0.1'); await once(reserved, 'listening')
const port = reserved.address().port; await new Promise((r) => reserved.close(r))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, DATA_DIR: directory, HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base,
    CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', CATSTUDY_AI_ENDPOINTS: endpoint, CATSTUDY_AI_TIMEOUT_MS: '120000' } })
let browser, logs = ''
server.stdout.on('data', (v) => { logs += v }); server.stderr.on('data', (v) => { logs += v })
async function api(path, method = 'GET', body) {
  const response = await fetch(base + '/api' + path, { method, headers: { origin: base, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  assert.ok(response.ok, `${path}: ${response.status}`); return response.json()
}
try {
  let ready = false
  for (let i = 0; i < 100; i++) { try { ready = (await fetch(base + '/api/health')).ok } catch {} if (ready) break; if (server.exitCode !== null) throw Error(logs); await new Promise((r) => setTimeout(r, 100)) }
  assert.ok(ready)
  if (real) {
    const tags = await (await fetch('http://127.0.0.1:11434/api/tags')).json()
    assert.ok(tags.models.some((item) => item.name === model && !item.remote_host && !item.remote_model), 'Installed local model required; no weights download')
  }
  await api('/chat/settings', 'PUT', { mode: 'LOCAL_SERVER', endpoint, model, consent: true, persistenceEnabled: true })
  const id = randomUUID(), date = new Date().toISOString()
  const history = ['Me fala o que é língua alemã', 'A língua alemã pertence ao sistema árabe.']
  await api('/chat/import', 'POST', { format: 'cat-chat-backup', version: 1, exportedAt: date, conversations: [{ id, title: 'Diagnóstico de continuidade', model, archived: false, storage: 'persistent', createdAt: date, updatedAt: date,
    messages: history.map((content, index) => ({ id: randomUUID(), conversationId: id, position: index + 1, role: index ? 'assistant' : 'user', content, model: index ? model : '', createdAt: date, updatedAt: date })) }] })
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = []
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(real ? 120000 : 10000)
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { window.__copiedChat = text } } }))
  await page.goto(base)
  await page.getByRole('button', { name: 'Alternar Cat Chat lateral', exact: true }).click()
  const lateral = page.locator('.cat-chat-lateral')
  await lateral.getByLabel('Mensagem do Cat Chat', { exact: true }).fill('Rascunho preservado')
  await lateral.getByRole('button', { name: 'Opções do Cat Chat', exact: true }).click()
  const options = page.getByRole('dialog', { name: 'Opções do Cat Chat', exact: true })
  await options.getByLabel('Conexão compartilhada do Cat Chat').filter({ hasText: 'Não verificado' }).waitFor()
  await options.getByRole('button', { name: 'Verificar conexão do Cat Chat', exact: true }).click()
  await options.getByLabel('Conexão compartilhada do Cat Chat').filter({ hasText: 'Conectado' }).waitFor()
  await options.getByRole('button', { name: 'Cat Chat · Modelos', exact: true }).click()
  const manager = page.getByRole('dialog', { name: 'Cat Chat · Modelos', exact: true })
  await manager.getByText('Conectado', { exact: true }).waitFor()
  await manager.getByRole('button', { name: 'Fechar modelos', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await options.evaluate((element) => element.scrollWidth <= element.clientWidth), true)
  await page.setViewportSize({ width: 1440, height: 1000 })
  if (!real) {
    await options.getByLabel('Modelo padrão do Cat Chat', { exact: true }).selectOption('fixture:b')
    await options.getByRole('button', { name: 'Salvar configuração do Cat Chat', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('[data-chat-default]')?.textContent === 'fixture:b')
    unavailable = true
    await options.getByRole('button', { name: 'Verificar conexão do Cat Chat', exact: true }).click()
    await options.getByLabel('Conexão compartilhada do Cat Chat').filter({ hasText: 'Indisponível' }).waitFor()
    await options.getByRole('alert').filter({ hasText: '/api/version' }).waitFor()
    unavailable = false
    await options.getByRole('button', { name: 'Verificar conexão do Cat Chat', exact: true }).click()
    await options.getByLabel('Conexão compartilhada do Cat Chat').filter({ hasText: 'Conectado' }).waitFor()
  }
  await options.getByRole('button', { name: 'Fechar opções do Cat Chat', exact: true }).click()
  assert.equal(await lateral.getByLabel('Mensagem do Cat Chat', { exact: true }).inputValue(), 'Rascunho preservado')
  await lateral.getByRole('button', { name: 'Expandir Cat Chat', exact: true }).click()
  const workspace = page.locator('.cat-chat-workspace')
  assert.equal(await workspace.getByLabel('Mensagem do Cat Chat', { exact: true }).inputValue(), 'Rascunho preservado')
  await page.getByRole('navigation', { name: 'Seções do Cat Chat' }).getByRole('button', { name: 'Configurações', exact: true }).click()
  const aside = page.getByRole('region', { name: 'Preferências do Cat Chat', exact: true })
  assert.equal(await aside.locator('[data-chat-default]').textContent(), real ? model : 'fixture:b')
  await aside.getByLabel('Conexão compartilhada do Cat Chat').filter({ hasText: 'Conectado' }).waitFor()
  if (!real) {
    await page.getByRole('button', { name: 'Configurações', exact: true }).last().click()
    const global = page.getByRole('dialog', { name: 'Configurações e dados' })
    await global.getByRole('button', { name: 'Configurar Cat Chat / IA', exact: true }).click()
    assert.equal(await global.getByLabel('Modelo padrão do Cat Chat', { exact: true }).inputValue(), 'fixture:b')
    await global.getByLabel('Modelo padrão do Cat Chat', { exact: true }).selectOption('fixture:a')
    await global.getByRole('button', { name: 'Salvar configuração do Cat Chat', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('[data-chat-default]')?.textContent === 'fixture:a')
    await page.getByRole('button', { name: 'Fechar configurações', exact: true }).click()
  }
  await aside.getByRole('button', { name: 'Voltar às conversas', exact: true }).click()
  await page.getByText('Diagnóstico de continuidade', { exact: true }).first().click()
  await workspace.getByText(history[1], { exact: true }).waitFor()
  if (!real) {
    const other = await api('/chat/conversations', 'POST', { title: 'Outro modelo', model: 'fixture:b', storage: 'persistent' })
    await page.getByRole('navigation', { name: 'Seções do Cat Chat' }).getByRole('button', { name: 'Configurações', exact: true }).click()
    await aside.getByLabel('Modelo da conversa', { exact: true }).selectOption('fixture:b')
    await page.waitForFunction(() => document.querySelector('[data-chat-active]')?.textContent === 'fixture:b')
    await aside.getByLabel('Modelo da conversa', { exact: true }).selectOption('fixture:a')
    await page.waitForFunction(() => document.querySelector('[data-chat-active]')?.textContent === 'fixture:a')
    assert.equal((await api(`/chat/conversations/${other.conversation.id}`)).conversation.model, 'fixture:b')
    await aside.getByRole('button', { name: 'Ajustar geração do modelo', exact: true }).click()
    const profile = page.getByRole('dialog', { name: 'Perfil de geração do Cat Chat', exact: true })
    await profile.getByLabel('Raciocínio do modelo').selectOption('off')
    await profile.getByRole('button', { name: 'Salvar perfil do modelo', exact: true }).click()
    await profile.getByRole('status').filter({ hasText: 'Perfil salvo' }).waitFor()
    await profile.getByRole('button', { name: 'Fechar perfil', exact: true }).click()
    await aside.getByRole('definition').filter({ hasText: /^off$/ }).waitFor()
    await aside.getByRole('button', { name: 'Voltar às conversas', exact: true }).click()
  }
  const followup = 'Como ela veio do sistema árabe?'
  await workspace.getByLabel('Mensagem do Cat Chat', { exact: true }).fill(followup)
  await workspace.getByRole('button', { name: 'Enviar e gerar', exact: true }).click()
  await workspace.getByText('Resposta concluída e registrada.', { exact: true }).waitFor()
  const conversations = await api('/chat/conversations?limit=50&archived=all')
  const thread = conversations.conversations.find((item) => item.title === 'Diagnóstico de continuidade')
  const messages = await api(`/chat/conversations/${thread.id}/messages?limit=100`), answer = messages.messages.at(-1).content
  assert.deepEqual(requests.at(-1).messages.slice(1).map(({ role, content }) => ({ role, content })), [
    { role: 'user', content: history[0] }, { role: 'assistant', content: history[1] }, { role: 'user', content: followup }])
  assert.match(requests.at(-1).messages[0].content, /Cat Chat/)
  assert.doesNotMatch(requests.at(-1).messages[0].content, /CatStudy AI|assistente de estudos/)
  assert.equal(answer, rawAnswers.at(-1))
  const article = workspace.locator('.chat-msg.is-assistant:not(.is-streaming)').last()
  await article.getByRole('button', { name: 'Copiar mensagem', exact: true }).click()
  assert.equal(await page.evaluate(() => window.__copiedChat), answer)
  const rendered = await article.locator('.chat-msg-body').innerText()
  mkdirSync('artifacts', { recursive: true })
  writeFileSync(`artifacts/chat-v14-${real ? 'real' : 'fixture'}.json`, JSON.stringify({ kind: real ? 'real model quality: manual assessment required' : 'fixture transport only, no factual quality claim', model, request: requests.at(-1), raw: rawAnswers.at(-1), persisted: answer, rendered, copied: await page.evaluate(() => window.__copiedChat) }, null, 2))
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value }, theme)
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: `artifacts/chat-v14-${real ? 'real' : 'fixture'}-${theme}.png`, fullPage: true })
  }
  assert.deepEqual(errors, [])
  console.log(`V1.4 ${real ? 'real diagnostic (quality assessed separately)' : 'fixture'} OK: shared aside/lateral/expanded settings and connection, failure/recovery, draft, ordered history, raw/persisted/copied equality, mobile/themes.`)
} finally {
  await browser?.close()
  if (server.exitCode === null) { const ended = once(server, 'exit'); server.kill(); await ended }
  fixture.closeAllConnections(); await new Promise((r) => fixture.close(r))
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-v14-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
