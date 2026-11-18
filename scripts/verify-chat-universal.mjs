import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

const real = process.argv.includes('--real'), directory = mkdtempSync(join(tmpdir(), 'cat-universal-browser-'))
let requests = [], unloads = 0
const fixture = createServer(async (req, res) => {
  if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'fixture:chat', size: 500000000 }] })); return }
  let raw = ''; for await (const chunk of req) raw += chunk
  const body = JSON.parse(raw)
  if (req.url === '/api/show') { res.end(JSON.stringify({ thinking: { values: [false, true], default: true }, model_info: {
    'general.architecture': 'llama', 'llama.context_length': 32768, 'llama.block_count': 28, 'llama.embedding_length': 1024,
    'llama.attention.head_count': 16, 'llama.attention.head_count_kv': 8 } })); return }
  if (req.url === '/api/generate') { assert.equal(body.keep_alive, 0); assert.equal(body.prompt, undefined); unloads++; res.end('{"done":true}'); return }
  assert.equal(req.url, '/api/chat')
  requests.push(body)
  assert.match(body.messages[0].content, /Cat Chat, um assistente de inteligência artificial de propósito geral/)
  assert.doesNotMatch(body.messages[0].content, /Você é o CatStudy AI/)
  res.setHeader('content-type', 'application/x-ndjson')
  res.write(JSON.stringify({ message: { thinking: 'INTERNAL_TRACE /no_think', content: '' }, done: false }) + '\n')
  res.end(JSON.stringify({ message: { content: '食べる（たべる）: comer. svg é texto legítimo.\n\n```svg\n<svg></svg>\n```' }, done: true }) + '\n')
})
fixture.listen(0, '127.0.0.1'); await once(fixture, 'listening')
const endpoint = real ? 'http://127.0.0.1:11434' : `http://127.0.0.1:${fixture.address().port}`
const model = real ? 'qwen3:0.6b' : 'fixture:chat'
const reserved = createServer().listen(0, '127.0.0.1'); await once(reserved, 'listening')
const port = reserved.address().port; await new Promise((r) => reserved.close(r))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, DATA_DIR: directory, HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base,
    CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', CATSTUDY_AI_ENDPOINTS: endpoint, CATSTUDY_AI_TIMEOUT_MS: '120000' } })
let browser, logs = ''
server.stdout.on('data', (v) => { logs += v }); server.stderr.on('data', (v) => { logs += v })
const api = async (path, method = 'GET', body) => {
  const response = await fetch(base + '/api' + path, { method, headers: { origin: base, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}) })
  assert.ok(response.ok, `${path}: ${response.status}`); return response.json()
}
const results = []
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    if (server.exitCode !== null) throw Error(logs)
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(ready)
  if (real) {
    const tags = await (await fetch(endpoint + '/api/tags')).json()
    assert.ok(tags.models.some((m) => m.name === model && !m.remote_host && !m.remote_model), 'Existing local weights required; no download is implemented')
  }
  await api('/chat/settings', 'PUT', { mode: 'LOCAL_SERVER', endpoint, model, consent: true, persistenceEnabled: true })
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = []
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(real ? 120000 : 10000)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text) => { window.__copiedChat = text }
    } })
  })
  await page.goto(base)
  await page.getByRole('button', { name: 'Alternar Cat Chat lateral', exact: true }).click()
  const chat = page.locator('.cat-chat-lateral')
  await chat.getByText('Modelo local configurado:', { exact: false }).waitFor()
  assert.equal(requests.length, 0)
  async function configure(thinking) {
    if (thinking === 'on' && !real) await page.setViewportSize({ width: 390, height: 844 })
    await chat.getByRole('button', { name: 'Ajustar geração do modelo', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Perfil de geração do Cat Chat', exact: true })
    await dialog.getByLabel('Raciocínio do modelo').selectOption(thinking)
    if (thinking === 'on' && !real) {
      assert.equal(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth), true)
      mkdirSync('artifacts', { recursive: true })
      await page.screenshot({ path: 'artifacts/chat-profile-mobile.png', fullPage: true })
    }
    if (!real && thinking === 'off') {
      await dialog.getByLabel('Contexto em tokens').fill('8192')
      await dialog.getByLabel('RAM para geração', { exact: true }).fill('8')
      await dialog.getByLabel('VRAM para geração').fill('4')
      await dialog.getByLabel('Retenção do modelo').selectOption('60')
      await dialog.getByLabel('Conferi os recursos', { exact: false }).check()
    }
    await dialog.getByRole('button', { name: 'Salvar perfil do modelo', exact: true }).click()
    await dialog.getByRole('status').filter({ hasText: 'Perfil salvo' }).waitFor()
    await dialog.getByRole('button', { name: 'Fechar perfil', exact: true }).click()
    if (thinking === 'on' && !real) await page.setViewportSize({ width: 1440, height: 1000 })
    assert.equal((await api('/chat/models/profile', 'POST', { model })).profile.thinking, thinking)
  }
  async function send(text, mode) {
    const count = await chat.locator('.chat-msg.is-assistant:not(.is-streaming)').count()
    await chat.getByLabel('Mensagem do Cat Chat', { exact: true }).fill(text)
    await chat.getByRole('button', { name: 'Enviar e gerar', exact: true }).click()
    await chat.getByText('Resposta concluída e registrada.', { exact: true }).waitFor()
    assert.equal(await chat.locator('.chat-msg.is-assistant:not(.is-streaming)').count(), count + 1)
    assert.equal(await chat.getByLabel('Mensagem do Cat Chat', { exact: true }).inputValue(), '')
    const list = await api('/chat/conversations?limit=50&archived=all')
    const messages = await api(`/chat/conversations/${list.conversations[0].id}/messages?limit=100`)
    const answer = messages.messages.at(-1)
    assert.equal(answer.role, 'assistant')
    assert.ok(answer.content.trim()); assert.doesNotMatch(answer.content, /INTERNAL_TRACE|\/no_think|<think>/)
    results.push({ mode, prompt: text, answer: answer.content })
    return answer
  }
  await send('Responda em uma frase curta: o que é café?', 'auto')
  await send('Explique o verbo japonês 食べる com um exemplo em hiragana e kanji. Seja breve.', 'auto')
  await configure('on'); await send('Now answer only in English: what is 2 + 2?', 'on')
  await configure('off'); const answer = await send('Agora responda somente em português: quanto é 2 + 2?', 'off')
  const article = chat.locator('.chat-msg.is-assistant:not(.is-streaming)').last()
  await article.getByRole('button', { name: 'Copiar mensagem', exact: true }).click()
  assert.equal(await page.evaluate(() => window.__copiedChat), answer.content)
  const copied = await article.evaluate((element) => {
    const selection = window.getSelection(), range = document.createRange()
    range.selectNode(element); selection.removeAllRanges(); selection.addRange(range)
    const data = new DataTransfer(), event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data })
    element.dispatchEvent(event); selection.removeAllRanges()
    return { plain: data.getData('text/plain'), html: data.getData('text/html'), prevented: event.defaultPrevented }
  })
  assert.ok(copied.prevented); assert.doesNotMatch(copied.html, /<svg[\s>]/i)
  assert.doesNotMatch(copied.plain, /Copiar|Regenerar resposta/)
  if (!real) {
    assert.match(copied.plain, /svg é texto legítimo/)
    assert.equal(Object.hasOwn(requests[0], 'think'), false)
    assert.equal(requests.at(-2).think, true); assert.equal(requests.at(-1).think, false)
    assert.equal(requests.at(-1).options.num_ctx, 8192); assert.equal(requests.at(-1).keep_alive, 60)
    assert.equal(unloads, 0)
  }
  mkdirSync('artifacts', { recursive: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => { document.documentElement.dataset.theme = theme }, theme)
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: `artifacts/chat-universal-${real ? 'real' : 'fixture'}-${theme}.png`, fullPage: true })
  }
  assert.deepEqual(errors, [])
  if (real) writeFileSync('artifacts/chat-universal-real.json', JSON.stringify({ at: new Date().toISOString(), model, endpoint, results }, null, 2))
  console.log(`Universal Chat ${real ? 'real installed model' : 'fixture'} OK: general/Japanese/language continuity, auto/on/off, profile, context/retention, copying raw messages and selection without icon markup, themes/mobile.`)
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) { mkdirSync('artifacts', { recursive: true }); await page.screenshot({ path: 'artifacts/chat-universal-failure.png', fullPage: true }) }
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) { const ended = once(server, 'exit'); server.kill(); await ended }
  fixture.closeAllConnections(); await new Promise((r) => fixture.close(r))
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-universal-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
