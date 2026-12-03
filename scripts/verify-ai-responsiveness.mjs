import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const directory = mkdtempSync(join(tmpdir(), 'cathub-ai-responsive-'))
let finishStream, failStream
const fixture = createServer(async (req, res) => {
  if (req.url === '/api/tags') {
    res.end(JSON.stringify({ models: [{ name: 'fixture:responsive', size: 1000 }] }))
    return
  }
  for await (const _chunk of req) { /* drain */ }
  res.setHeader('content-type', 'application/x-ndjson')
  const token = (text, done = false) => res.write(JSON.stringify({ message: { content: text }, done }) + '\n')
  // This metadata on a fence used to trap the renderer in an infinite loop.
  token('## Pesquisa longa\n\n' + 'Parágrafo de pesquisa com **detalhes** e exemplos.\n\n'.repeat(250)
    + '```typescript title=example.ts\nconst primeiro = true;\n')
  let count = 0
  const timer = setInterval(() => {
    if (count++ < 150) token(`// trecho ${count}\n`)
  }, 40)
  res.on('close', () => clearInterval(timer))
  finishStream = () => {
    clearInterval(timer)
    token('const fim = true;\n```\n\nPesquisa concluída.', true)
    res.end()
  }
  failStream = () => { clearInterval(timer); res.end() }
})
fixture.listen(0, '127.0.0.1')
await once(fixture, 'listening')
const endpoint = `http://127.0.0.1:${fixture.address().port}`
const socket = createNetServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: {
    ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'),
    CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '',
    HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base,
    CATSTUDY_AI_ENDPOINTS: endpoint
  },
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
let browser, logs = ''
server.stdout.on('data', (chunk) => { logs += chunk })
server.stderr.on('data', (chunk) => { logs += chunk })
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(logs)
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.ok(ready, logs)
  const api = async (path, method, data) => {
    const response = await fetch(base + '/api' + path, {
      method, headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify(data)
    })
    assert.ok(response.ok, await response.clone().text())
    return response.json()
  }
  await api('/ai/settings', 'PUT', {
    mode: 'LOCAL_SERVER', endpoint, model: 'fixture:responsive', consent: true, historyEnabled: false
  })
  const { page: note } = await api('/pages', 'POST', { title: 'Nota durante geração' })
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  page.setDefaultTimeout(10000)
  const errors = []
  let chatRequests = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/ai/chat') chatRequests++
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base + '/#/chat')
  const box = page.getByLabel('Mensagem para o Chat de IA', { exact: true })
  await box.waitFor({ state: 'visible' })
  await page.getByRole('button', { name: 'Enviar mensagem', exact: true }).waitFor()
  await box.fill('Explique profundamente este assunto, com código e exemplos.')
  await box.press('Enter')
  await page.locator('.is-streaming .ai-md-code code').waitFor()
  assert.equal(await box.isEnabled(), true)
  assert.equal(await box.inputValue(), '')
  const nextDraft = 'Próxima pergunta digitada enquanto a IA trabalha'
  await box.pressSequentially(nextDraft, { delay: 4 })
  const viewport = page.locator('.chat-ws-viewport')
  await viewport.evaluate((el) => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')) })
  const previousLength = await page.locator('.is-streaming').innerText().then((text) => text.length)
  await page.waitForFunction((length) => document.querySelector('.is-streaming')?.textContent.length > length + 40, previousLength)
  assert.ok(await viewport.evaluate((el) => el.scrollTop < 20), 'Reading older text must not force scrolling to the end')
  await page.getByRole('button', { name: 'Biblioteca', exact: true }).click()
  await page.locator('.recent-item').filter({ hasText: note.title }).click()
  const editor = page.getByRole('textbox', { name: 'Conteúdo do editor', exact: true })
  await editor.fill('Continuei escrevendo na nota durante a resposta da IA.')
  await page.keyboard.press('Control+s')
  await page.locator('.save-badge.saved').waitFor()
  await page.getByRole('button', { name: 'Chat de IA', exact: true }).click()
  await page.locator('.is-streaming').waitFor()
  assert.equal(await box.inputValue(), nextDraft)
  finishStream()
  await page.getByRole('button', { name: 'Regenerar', exact: true }).waitFor()
  assert.equal(await box.inputValue(), nextDraft, 'Completion must preserve the next draft')
  await box.press('Enter')
  await page.locator('.is-streaming .ai-md-code').waitFor()
  await box.fill('Rascunho preservado ao cancelar')
  await page.waitForFunction(() => document.querySelector('textarea[aria-label="Mensagem para o Chat de IA"]')?.value === 'Rascunho preservado ao cancelar')
  const requestsBeforeCancel = chatRequests
  await page.getByRole('button', { name: 'Parar geração', exact: true }).click()
  await page.waitForTimeout(160)
  assert.equal(chatRequests, requestsBeforeCancel, 'Stopping must not submit a new generation')
  assert.equal(await box.inputValue(), 'Rascunho preservado ao cancelar')
  await box.press('Enter')
  await page.locator('.is-streaming .ai-md-code').waitFor()
  await box.fill('Rascunho preservado se a conexão falhar')
  failStream()
  await page.locator('.chat-ws-alert[role="alert"]').waitFor()
  assert.equal(await box.inputValue(), 'Rascunho preservado se a conexão falhar')
  // The optional panel uses the same streaming engine and must remain editable too.
  await page.getByRole('button', { name: 'Biblioteca', exact: true }).click()
  await page.getByRole('button', { name: 'CatHub AI', exact: true }).click()
  const panelBox = page.getByLabel('Mensagem ou instrução adicional', { exact: true })
  await panelBox.fill('Pergunta pelo painel lateral')
  await page.getByRole('button', { name: 'Gerar resposta', exact: true }).click()
  await page.locator('.ai-preview-response .ai-md-code').waitFor()
  await panelBox.fill('Próxima pergunta pelo painel')
  finishStream()
  await page.getByText('Resposta gerada. Confira o conteúdo antes de usar.', { exact: true }).waitFor()
  assert.equal(await panelBox.inputValue(), 'Próxima pergunta pelo painel')
  await panelBox.press('Enter')
  await page.locator('.ai-preview-response .ai-md-code').waitFor()
  await page.locator('.ai-clear').click()
  await page.waitForTimeout(160)
  assert.equal(await panelBox.inputValue(), '', 'Clearing must not restore an old cancelled prompt')
  assert.equal(await page.locator('.ai-preview-response').count(), 0)
  assert.deepEqual(errors, [])
  console.log('AI responsiveness OK: long malformed Markdown, typing during streaming, scroll control, navigation/note autosave, preserved drafts on success/cancel/error, and side panel.')
} finally {
  await browser?.close()
  fixture.closeAllConnections()
  await new Promise((resolve) => fixture.close(resolve))
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-ai-responsive-'))
  rmSync(directory, { recursive: true, force: true })
}
