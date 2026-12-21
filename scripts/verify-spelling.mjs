import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createServer } from 'node:net'

const directory = mkdtempSync(join(tmpdir(), 'cathub-spelling-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '',
    DATA_DIR: directory, HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base },
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '', browser
server.stdout.on('data', chunk => { logs += chunk })
server.stderr.on('data', chunk => { logs += chunk })
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(logs)
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.ok(ready, logs)
  await fetch(base + '/api/auth/status')
  const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  const content = { type: 'doc', content: [
    paragraph('Estruturas gramaticais: What do you study? Where did you travel? Você concorda?'),
    { type: 'paragraph', content: [
      { type: 'text', text: 'stu', marks: [{ type: 'bold' }] }, { type: 'text', text: 'dy' }
    ] },
    { type: 'table', content: [{ type: 'tableRow', content: [
      { type: 'tableCell', content: [paragraph('Simple Present subject base verb')] },
      { type: 'tableCell', content: [paragraph('studdy portugês')] }
    ] }] },
    { type: 'codeBlock', content: [{ type: 'text', text: 'ignorrecode' }] }
  ] }
  const response = await fetch(base + '/api/pages', { method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ title: 'Teste dos idiomas', content }) })
  assert.ok(response.ok, await response.clone().text())
  const created = await response.json()
  const id = created.page?.id ?? created.id
  // Creation may initialize content separately from title.
  const patch = await fetch(`${base}/api/pages/${id}`, { method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ content }) })
  assert.ok(patch.ok, await patch.text())
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const context = await browser.newContext()
  const external = [], errors = []
  await context.route('**/*', route => {
    if (!route.request().url().startsWith(base + '/')) {
      external.push(route.request().url())
      return route.abort()
    }
    return route.continue()
  })
  await context.addInitScript(() => {
    window.checkedBlocks = []
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (request, ...rest) {
      if (request?.kind === 'check') window.checkedBlocks.push(request.texts.length)
      return post.call(this, request, ...rest)
    }
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()) })
  page.on('requestfailed', request => {
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') {
      console.error('Request failed:', request.url(), request.failure())
    }
  })
  await page.goto(`${base}/#document=${id}`)
  const later = page.getByRole('button', { name: 'Depois', exact: true })
  await later.waitFor({ timeout: 5000 }).then(() => later.click()).catch(() => {})
  const editor = page.getByRole('textbox', { name: 'Conteúdo do editor' })
  await editor.waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.editor-spelling-error').length === 2, { timeout: 30000 })
  assert.deepEqual(await editor.locator('.editor-spelling-error').allTextContents(), ['studdy', 'portugês'])
  if (await later.isVisible()) await later.click()
  await editor.getByText('studdy', { exact: true }).click({ button: 'right' })
  const menu = page.getByRole('menu', { name: 'Correção em português e inglês' })
  await menu.getByRole('menuitem', { name: 'study', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.editor-spelling-error').length === 1)
  await page.waitForFunction(() => window.checkedBlocks.length >= 2)
  assert.equal(await page.evaluate(() => window.checkedBlocks.at(-1)), 1)
  await editor.getByText('portugês', { exact: true }).click({ button: 'right' })
  await menu.getByRole('menuitem', { name: 'português', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.editor-spelling-error').length === 0)
  await page.keyboard.press('Control+s')
  await page.waitForFunction(async url => {
    const data = await fetch(url).then(response => response.json())
    return JSON.stringify(data.page?.content ?? data.content).includes('study português')
  }, `${base}/api/pages/${id}`)
  await page.reload()
  await editor.waitFor()
  assert.ok((await editor.innerText()).includes('study português'))
  assert.equal(await editor.locator('.editor-spelling-error').count(), 0)
  await page.waitForFunction(() => window.checkedBlocks.length > 0)
  const worker = page.workers().find(w => w.url().includes('spelling.worker'))
  assert.ok(worker)
  const closed = once(worker, 'close')
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('cathub:editor-prefs-changed', { detail: { spellcheck: false } }))
  })
  await closed
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('cathub:editor-prefs-changed', { detail: { spellcheck: true } }))
  })
  await page.waitForFunction(() => window.checkedBlocks.length > 1)
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log('Bilingual spelling OK: mixed text and tables, Portuguese/English suggestions, replacement, save/reload, code exclusion and offline assets.')
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) console.error((await page.locator('body').innerText()).slice(-2000))
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-spelling-'))
  rmSync(directory, { recursive: true, force: true })
}
