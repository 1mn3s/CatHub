import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = String(socket.address().port)
await new Promise(resolve => socket.close(resolve))
const base = 'http://127.0.0.1:' + port
const root = mkdtempSync(join(tmpdir(), 'cathub-editors-'))
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, HOME: root, USERPROFILE: root, DATA_DIR: root, UPLOAD_DIR: join(root, 'uploads'),
    CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', PORT: port, HOST: '127.0.0.1', PUBLIC_ORIGIN: base },
  stdio: ['ignore', 'ignore', 'inherit']
})
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1550, height: 1050 } })
  page.setDefaultTimeout(10000)
  const errors = [], writes = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', r => {
    if (r.method() === 'PATCH' && r.url().includes('/api/pages/')) writes.push(r.url())
  })
  const request = async (path, method = 'GET', data) => {
    const res = await page.request.fetch(base + '/api' + path, { method, headers: { origin: base }, data })
    assert.ok(res.ok(), await res.text())
    return (await res.json()).page
  }
  for (let i = 0; i < 100; i++) {
    if (await fetch(base + '/api/health').then(r => r.ok).catch(() => false)) break
    await page.waitForTimeout(100)
  }
  const doc = text => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
  const create = title => request('/pages', 'POST', { title, content: doc(title) })
  const a = await create('Alpha'), b = await create('Beta'), c = await create('Gamma')
  const saved = async (id, text) => {
    for (let i = 0; i < 80; i++) {
      if ((await request('/pages/' + id)).plainText.trim() === text) return
      await page.waitForTimeout(100)
    }
    assert.fail('Missing edit for ' + text + ': ' + (await request('/pages/' + id)).plainText)
  }
  const editors = page.getByRole('textbox', { name: 'Conteúdo do editor' })
  const left = editors.first(), right = editors.nth(1)
  const append = async (editor, text) => {
    await editor.press('Control+End')
    await page.keyboard.insertText(text)
  }
  const navigate = id => page.evaluate(id => { location.hash = 'document=' + id }, id)
  const visible = text => page.waitForFunction(text =>
    document.querySelector('.ProseMirror')?.innerText.trim() === text, text)
  await page.goto(base + '/#document=' + a.id)
  await left.waitFor()
  await page.getByRole('button', { name: 'Depois', exact: true }).click({ timeout: 2000 }).catch(() => {})
  await append(left, '123')
  await left.press('Shift+ArrowLeft')
  await saved(a.id, 'Alpha123')
  assert.equal(await page.evaluate(() => getSelection().toString()), '3')
  await left.press('Control+z')
  await visible('Alpha')
  await left.press('Control+y')
  await visible('Alpha123')
  await append(left, '-switch')
  await navigate(b.id)
  await visible('Beta')
  await saved(a.id, 'Alpha123-switch')
  // A late read of an uncached note must not replace the latest navigation.
  let release
  const delayed = new Promise(resolve => { release = resolve })
  await page.route('**/api/pages/' + c.id, async route => {
    const response = await route.fetch()
    await delayed
    await route.fulfill({ response }).catch(() => {})
  })
  const started = page.waitForRequest(base + '/api/pages/' + c.id)
  await navigate(c.id)
  await started
  await navigate(a.id)
  await visible('Alpha123-switch')
  release()
  await page.unroute('**/api/pages/' + c.id)
  await page.locator('.editor-view-menu-trigger:visible').first().click()
  await page.getByRole('button', { name: 'Dividir tela', exact: true }).first().click()
  await right.waitFor()
  await page.getByLabel('Escolher nota ao lado').selectOption(b.id)
  await page.waitForFunction(() => document.querySelector('.split-reference-pane .ProseMirror')?.innerText.trim() === 'Beta')
  await append(left, '-left')
  await append(right, '-right')
  await page.evaluate(id => window.dispatchEvent(new CustomEvent('cathub:editor-insert',
    { detail: { documentId: id, nodes: [{ type: 'text', text: '!' }] } })), a.id)
  const closeSplit = page.getByRole('button', { name: 'Fechar visualização dividida', exact: true })
  await page.route('**/api/pages/' + b.id, route => route.request().method() === 'PATCH'
    ? route.fulfill({ status: 503, json: { error: 'simulated failure' } }) : route.continue())
  await closeSplit.click()
  await page.locator('.split-reference-pane').getByText('Erro ao salvar').waitFor()
  assert.equal((await right.innerText()).trim(), 'Beta-right')
  await page.unroute('**/api/pages/' + b.id)
  await closeSplit.click()
  await right.waitFor({ state: 'detached' })
  await saved(b.id, 'Beta-right')
  await saved(a.id, 'Alpha123-switch-left!')
  await append(left, '-closed')
  await page.getByRole('button', { name: 'Fechar aba Alpha' }).click()
  await saved(a.id, 'Alpha123-switch-left!-closed')
  await navigate(b.id)
  await visible('Beta-right')
  await navigate(a.id)
  await visible('Alpha123-switch-left!-closed')
  await request('/pages/' + b.id, 'PATCH', { content: doc('Beta remote') })
  const before = writes.length
  await navigate(b.id)
  await visible('Beta remote')
  await page.waitForTimeout(1000)
  assert.equal(writes.length, before, 'external refresh emitted an update')
  await append(left, '-local')
  await saved(b.id, 'Beta remote-local')
  // Deliver a newer SWR response only after typing into the cached document.
  await navigate(a.id)
  await visible('Alpha123-switch-left!-closed')
  await request('/pages/' + b.id, 'PATCH', { content: doc('Concurrent') })
  let deliver
  const blocked = new Promise(resolve => { deliver = resolve })
  await page.route('**/api/pages/' + b.id, async route => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    await blocked
    await route.fulfill({ response })
  })
  await navigate(b.id)
  await visible('Beta remote-local')
  await append(left, '-pending')
  deliver()
  await page.getByText('Conflito de edição detectado', { exact: true }).waitFor()
  assert.equal((await left.innerText()).trim(), 'Beta remote-local-pending')
  await page.getByRole('button', { name: 'Usar versão do servidor' }).click()
  await visible('Concurrent')
  const afterConflict = writes.length
  await page.getByRole('button', { name: 'Ler', exact: true }).first().click()
  await page.getByRole('button', { name: 'Editar', exact: true }).first().click()
  await page.waitForTimeout(1000)
  assert.equal(writes.length, afterConflict)
  assert.deepEqual(errors, [])
  console.log('Editor lifecycle OK: selection, undo, navigation, split, close, SWR, no write loop')
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  rmSync(root, { recursive: true, force: true })
}
