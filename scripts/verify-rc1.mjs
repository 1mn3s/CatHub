import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

const directory = mkdtempSync(join(tmpdir(), 'cat-rc1-browser-'))
const reserved = createServer().listen(0, '127.0.0.1'); await once(reserved, 'listening')
const port = reserved.address().port; await new Promise((r) => reserved.close(r))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], { windowsHide: true,
  env: { ...process.env, DATA_DIR: directory, HOST: '127.0.0.1', PORT: String(port),
    PUBLIC_ORIGIN: base, CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '' },
  stdio: ['ignore', 'pipe', 'pipe'] })
let browser, logs = ''
server.stdout.on('data', (chunk) => { logs += chunk }); server.stderr.on('data', (chunk) => { logs += chunk })
const api = async (path, method = 'GET', body) => {
  const response = await fetch(base + '/api' + path, { method,
    headers: { origin: base, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  assert.ok(response.ok, `${path}: ${response.status}`); return response.json()
}
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    if (server.exitCode !== null) throw Error(logs)
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(ready)
  await api('/chat/settings', 'PUT', { mode: 'OFF', endpoint: '', model: '', consent: false, persistenceEnabled: true })
  const conversations = Array.from({ length: 60 }, (_, i) => {
    const id = randomUUID(), date = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()
    return { id, title: `RC1 ${i}`, model: 'fixture:tiny', archived: false, storage: 'persistent', createdAt: date, updatedAt: date,
      messages: Array.from({ length: i === 59 ? 125 : 1 }, (_, index) => ({ id: randomUUID(), conversationId: id,
        position: index + 1, role: 'user', content: `History ${i}/${index + 1}`, model: '', createdAt: date, updatedAt: date })) }
  })
  await api('/chat/import', 'POST', { format: 'cat-chat-backup', version: 1, exportedAt: new Date().toISOString(), conversations })
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = []
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000)
  await page.goto(base)
  assert.equal(await page.title(), 'Cat Hub')
  await page.getByRole('button', { name: 'Alternar Cat Chat lateral', exact: true }).click()
  const lateral = page.locator('.cat-chat-lateral')
  await lateral.locator('.chat-thread-list').getByText('History 59/125', { exact: true }).waitFor()
  assert.equal(await lateral.locator('.chat-thread-list').getByText('History 59/1', { exact: true }).count(), 0)
  await lateral.getByRole('button', { name: 'Carregar mensagens anteriores', exact: false }).click()
  await lateral.locator('.chat-thread-list').getByText('History 59/1', { exact: true }).waitFor()
  assert.equal(await lateral.locator('.chat-msg').count(), 125)
  await lateral.getByRole('button', { name: 'Carregar mais conversas', exact: false }).click()
  await page.waitForFunction(() => document.querySelectorAll('select[aria-label="Conversa ativa"] option').length === 60)
  const draft = 'Rascunho RC1 preservado após falha'
  await lateral.getByLabel('Mensagem do Cat Chat').fill(draft)
  await page.route('**/api/chat/conversations/*/messages', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Falha simulada de armazenamento"}' }) : route.continue())
  await lateral.getByRole('button', { name: 'Registrar mensagem manual', exact: true }).click()
  await lateral.getByRole('alert').filter({ hasText: 'Falha simulada' }).waitFor()
  assert.equal(await lateral.getByLabel('Mensagem do Cat Chat').inputValue(), draft)
  assert.equal(await lateral.locator('.chat-msg').count(), 125)
  await page.unroute('**/api/chat/conversations/*/messages')
  await lateral.getByRole('button', { name: 'Expandir Cat Chat', exact: true }).click()
  await page.locator('.cat-chat-workspace').waitFor()
  assert.equal(await page.getByLabel('Mensagem do Cat Chat').inputValue(), draft)
  await page.locator('.chat-conv-item').filter({ hasText: /^RC1 0$/ }).locator('.chat-conv-select').click()
  await page.locator('.chat-thread-list').getByText('History 0/1', { exact: true }).waitFor()
  // A filtered first page must not erase the active conversation's metadata.
  await page.getByLabel('Buscar no histórico do chat').fill('RC1 59')
  await page.waitForFunction(() => document.querySelectorAll('.chat-conv-item').length === 1)
  assert.equal(await page.getByLabel('Mensagem do Cat Chat').inputValue(), draft)
  assert.equal((await page.locator('.cat-chat-header-left').innerText()).includes('RC1 0'), true)
  await page.getByRole('button', { name: 'Configurações', exact: true }).last().click()
  const settings = page.getByRole('dialog', { name: 'Configurações e dados', exact: true })
  await settings.getByRole('button', { name: 'Configurar Cat Chat / IA', exact: true }).click()
  const single = { format: 'cat-chat-conversation', version: 1, exportedAt: new Date().toISOString(),
    conversation: { ...conversations[0], messages: undefined }, messages: conversations[0].messages }
  page.once('dialog', (dialog) => dialog.accept())
  await settings.getByLabel('Arquivo de backup do Cat Chat').setInputFiles({ name: 'rc1-chat.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(single)) })
  await page.waitForFunction(async () => (await (await fetch('/api/chat/conversations?archived=all&limit=1')).json()).total === 61)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Modo lateral', exact: true }).click()
  assert.equal(await lateral.getByLabel('Mensagem do Cat Chat').inputValue(), draft)
  assert.match(await lateral.getByLabel('Conversa ativa', { exact: true }).locator('option:checked').innerText(), /^RC1 0/)
  mkdirSync('artifacts', { recursive: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => { document.documentElement.dataset.theme = theme }, theme)
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: `artifacts/rc1-${theme}-mobile.png`, fullPage: true })
  }
  assert.deepEqual(errors, [])
  console.log('RC1 browser OK: 60 conversations, 125 messages, pagination, draft on failure, selected thread after filtering, lateral/expanded, additive import, themes/mobile, no inference.')
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) { mkdirSync('artifacts', { recursive: true }); await page.screenshot({ path: 'artifacts/rc1-failure.png', fullPage: true }) }
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) { const ended = once(server, 'exit'); server.kill(); await ended }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-rc1-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
