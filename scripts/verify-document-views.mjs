import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const directory = mkdtempSync(join(tmpdir(), 'cathub-document-views-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'),
    CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', HOST: '127.0.0.1',
    PORT: String(port), PUBLIC_ORIGIN: base }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '', browser, page
server.stdout.on('data', chunk => { logs += chunk })
server.stderr.on('data', chunk => { logs += chunk })
const request = async (path, method = 'GET', body) => {
  const response = await fetch(base + '/api' + path, { method,
    headers: { origin: base, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${await (response.ok ? Promise.resolve('') : response.text())}`)
  return response.json()
}
try {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(logs)
    try { if ((await fetch(base + '/api/health')).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  const { page: note } = await request('/pages', 'POST', { title: 'Projeto de estudo' })
  browser = await chromium.launch()
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/#/library/' + note.id)
  await page.locator('.tiptap-body').fill('Conceito preservado antes de trocar o tipo')
  await page.getByLabel('Tipo do documento', { exact: true }).selectOption('mindmap')
  await page.locator('.visual-document [aria-label="Texto do nó selecionado"]').waitFor()
  assert.equal(await page.locator('.tiptap-body').count(), 0)
  await page.getByLabel('Texto do nó selecionado').fill('Ideia central personalizada')
  await page.getByRole('button', { name: '+ Subtópico', exact: true }).click()
  await page.getByLabel('Tipo do documento', { exact: true }).selectOption('mermaid')
  await page.getByRole('button', { name: 'Editar código', exact: true }).click()
  await page.getByLabel('Código do fluxograma').fill('flowchart LR\n A[Estudar] --> B[Revisar]')
  await page.getByLabel('Tipo do documento', { exact: true }).selectOption('mindmap')
  assert.equal(await page.getByLabel('Texto do nó selecionado').inputValue(), 'Ideia central personalizada')
  await page.reload()
  await page.getByLabel('Texto do nó selecionado').waitFor()
  assert.equal(await page.getByLabel('Texto do nó selecionado').inputValue(), 'Ideia central personalizada')
  const stored = (await request('/pages/' + note.id)).page
  assert.equal(stored.content.attrs.documentView, 'mindmap')
  assert.ok(JSON.stringify(stored.content).includes('Conceito preservado antes de trocar o tipo'))
  assert.ok(JSON.stringify(stored.content).includes('Estudar'))
  for (const query of ['', '?search=Projeto']) {
    const result = (await request('/pages' + query)).pages.find(item => item.id === note.id)
    assert.equal(result.documentView, 'mindmap')
  }
  mkdirSync('artifacts/document-views', { recursive: true })
  await page.screenshot({ path: 'artifacts/document-views/mindmap.png', fullPage: true })
  // The + creates a regular note under a visual parent.
  await page.getByRole('button', { name: 'Nova subnota', exact: true }).click()
  await page.locator('.tiptap-body').waitFor()
  await page.waitForFunction(id => !location.hash.endsWith(id), note.id)
  const childId = new URL(page.url()).hash.split('/').at(-1)
  assert.notEqual(childId, note.id)
  assert.equal((await request('/pages/' + childId)).page.parentId, note.id)
  assert.equal(await page.getByLabel('Tipo do documento', { exact: true }).inputValue(), 'note')
  // A map can also live under a note; type changes keep identity and parent.
  const { page: root } = await request('/pages', 'POST', { title: 'Nota mãe' })
  await request('/pages/batch', 'POST', { action: 'move', ids: [note.id], parentId: root.id })
  await page.goto(base + '/#/library/' + root.id)
  await page.reload()
  await page.locator('.document-children').getByRole('button', { name: note.title, exact: true }).click()
  await page.getByLabel('Texto do nó selecionado').waitFor()
  assert.equal((await request('/pages/' + note.id)).page.parentId, root.id)
  // Context menu changes the same item; opening it still uses its saved format.
  await page.getByRole('button', { name: 'Mais ações de Projeto de estudo', exact: true }).click()
  await page.getByRole('menu').getByLabel('Tipo do documento', { exact: true }).selectOption('kanban')
  await page.locator('.visual-document [aria-label="Quadro Kanban"]').waitFor()
  await page.getByLabel('Tipo do documento', { exact: true }).selectOption('note')
  await page.locator('.tiptap-body').waitFor()
  assert.ok((await page.locator('.tiptap-body').textContent()).includes('Conceito preservado antes de trocar o tipo'))
  await page.getByLabel('Tipo do documento', { exact: true }).selectOption('mindmap')
  await page.getByLabel('Texto do nó selecionado').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'artifacts/document-views/mobile.png', fullPage: true, animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.deepEqual(errors, [])
  console.log('Document views OK: text and visual data preserved, header/context switching, persistence, search types, mixed hierarchy, + creates notes and mobile layout.')
} catch (error) {
  if (page) {
    mkdirSync('artifacts/document-views', { recursive: true })
    await page.screenshot({ path: 'artifacts/document-views/failure.png', fullPage: true })
  }
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-document-views-'))
  rmSync(directory, { recursive: true, force: true })
}
