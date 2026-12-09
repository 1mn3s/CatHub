import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createServer } from 'node:net'

const directory = mkdtempSync(join(tmpdir(), 'cathub-note-recovery-'))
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
let browser, page, logs = ''
const writes = []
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
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => {
    localStorage.setItem('cathub.editor.v1', JSON.stringify({ mode: 'full', fontSize: 18, spellcheck: false, autoImageLayout: true }))
  })
  const request = async (path, method = 'GET', data) => {
    const response = await context.request.fetch(base + '/api' + path, { method,
      headers: { origin: base }, ...(data === undefined ? {} : { data }) })
    assert.ok(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`)
    return response.json()
  }
  const waitForPage = async (id, predicate) => {
    let saved
    for (let i = 0; i < 100; i++) {
      saved = (await request(`/pages/${id}`)).page
      if (predicate(saved)) return saved
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.fail(`Note was not persisted: ${JSON.stringify(saved?.content)}`)
  }
  await request('/auth/status')
  const folder = (await request('/pages', 'POST', { title: 'Pasta protegida teste' })).page
  await request('/workspace/library', 'PATCH', { id: folder.id, kind: 'folder', icon: 'folder' })
  const para = text => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  const note = (await request('/pages', 'POST', { title: 'Nota de recuperação', parentId: folder.id,
    content: { type: 'doc', content: [para('Texto original')] } })).page
  page = await context.newPage()
  page.on('request', request => {
    if (request.method() !== 'PATCH' || !/\/api\/pages\/[^/]+$/.test(request.url())) return
    const payload = request.postDataJSON()
    writes.push({ url: request.url(), version: payload.expectedVersion,
      images: payload.content?.content?.filter(node => node.type === 'image').map(node => node.attrs) })
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/#document=${note.id}`)
  const editor = page.getByRole('textbox', { name: 'Conteúdo do editor' })
  await editor.waitFor()
  await request(`/pages/${folder.id}/password`, 'POST', { password: 'teste1234' })
  await page.reload()
  await editor.waitFor()
  const later = page.getByRole('button', { name: 'Depois', exact: true })
  await later.waitFor({ timeout: 4000 }).then(() => later.click()).catch(() => {})
  await request(`/pages/${folder.id}/lock-session`, 'POST', {})
  const denied = page.waitForResponse(response => response.url().endsWith(`/pages/${note.id}`) && response.status() === 423)
  await editor.click()
  await editor.press('Control+End')
  await page.keyboard.insertText(' alteração recuperada')
  await denied
  const unlock = page.getByRole('dialog', { name: `Desbloquear "${folder.title}"` })
  await unlock.waitFor()
  assert.ok((await editor.innerText()).includes('alteração recuperada'))
  await unlock.getByLabel('Senha', { exact: true }).fill('incorreta')
  await unlock.getByRole('button', { name: 'Desbloquear', exact: true }).click()
  await unlock.getByRole('alert').waitFor()
  await unlock.getByRole('button', { name: 'Fechar', exact: true }).click()
  await page.getByRole('button', { name: 'Tentar salvar novamente' }).click()
  await unlock.waitFor()
  await unlock.getByLabel('Senha', { exact: true }).fill('teste1234')
  await unlock.getByRole('button', { name: 'Desbloquear', exact: true }).click()
  await unlock.waitFor({ state: 'hidden' })
  await waitForPage(note.id, saved => saved.plainText.includes('alteração recuperada'))
  await page.getByRole('button', { name: 'Alterar ícone', exact: true }).click()
  const icon = page.getByRole('dialog', { name: `Ícone de ${note.title}` })
  await icon.getByRole('button', { name: 'Ícone rocket', exact: true }).click()
  await icon.getByRole('button', { name: 'Salvar ícone' }).click()
  await icon.waitFor({ state: 'hidden' })
  assert.equal((await request('/workspace/library'))[note.id].icon, 'rocket')
  await page.reload()
  await editor.waitFor()
  assert.ok((await editor.innerText()).includes('alteração recuperada'))
  await page.locator('.tree-item').filter({ hasText: note.title }).locator('svg.lucide-rocket').waitFor()
  await editor.click()
  await editor.press('Control+End')
  await page.keyboard.insertText(' salvo antes de trancar')
  await page.locator('.tree-item').filter({ hasText: folder.title }).click({ button: 'right' })
  const locked = page.waitForResponse(response => response.url().endsWith(`/pages/${folder.id}/lock-session`))
  await page.getByRole('menuitem', { name: 'Trancar pasta agora', exact: true }).click()
  await locked
  const forbidden = await context.request.get(`${base}/api/pages/${note.id}`)
  assert.equal(forbidden.status(), 423)
  await request(`/pages/${folder.id}/unlock`, 'POST', { password: 'teste1234' })
  assert.ok((await request(`/pages/${note.id}`)).page.plainText.includes('salvo antes de trancar'))
  console.log('Folder recovery OK: HTTP 423, wrong password, cancel/retry, pending edits, unlock/save/reload and custom note icon.')

  const upload = await context.request.post(base + '/api/uploads', { headers: { origin: base },
    multipart: { file: { name: 'teste.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64') } } })
  assert.ok(upload.ok(), await upload.text())
  const { url } = await upload.json()
  const imageNote = (await request('/pages', 'POST', { title: 'Teste imagens', content: { type: 'doc', content: [
    para('Imagens lado a lado'),
    { type: 'image', attrs: { src: url, alt: 'Imagem A', caption: 'Legenda original', width: 250 } },
    { type: 'image', attrs: { src: url, alt: 'Imagem B', width: 250 } }, para('Texto após as imagens')
  ] } })).page
  await page.goto(`${base}/#document=${imageNote.id}`)
  await editor.waitFor()
  const images = editor.locator('.cathub-rich-image')
  await images.nth(1).waitFor()
  const firstBox = await images.nth(0).boundingBox(), secondBox = await images.nth(1).boundingBox()
  assert.ok(secondBox.x > firstBox.x && Math.abs(secondBox.y - firstBox.y) < 3, 'Auto images should share a row')
  await editor.getByRole('img', { name: 'Imagem A', exact: true }).click()
  await editor.getByRole('button', { name: 'Legenda da imagem', exact: true }).click()
  const caption = editor.getByRole('textbox', { name: 'Legenda da imagem', exact: true })
  await caption.fill('Legenda cancelada')
  await caption.press('Escape')
  assert.equal(await images.nth(0).locator('figcaption').innerText(), 'Legenda original')
  await editor.getByRole('img', { name: 'Imagem A', exact: true }).click()
  await editor.getByRole('button', { name: 'Legenda da imagem', exact: true }).click()
  await caption.fill('Legenda pesquisável')
  await caption.press('Enter')
  await waitForPage(imageNote.id, saved => saved.plainText.includes('Legenda pesquisável'))
  await editor.getByRole('img', { name: 'Imagem A', exact: true }).click()
  await editor.getByRole('button', { name: /Auto \(lado a lado\)/ }).click()
  const handle = editor.getByRole('button', { name: 'Redimensionar imagem pela direita' }).first()
  const before = (await images.nth(0).boundingBox()).width
  const box = await handle.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 35, box.y + box.height / 2)
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel')))
  await page.mouse.up()
  assert.equal(Math.round((await images.nth(0).boundingBox()).width), Math.round(before))
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 65, box.y + box.height / 2)
  await page.mouse.up()
  await waitForPage(imageNote.id, saved => saved.content.content.some(node =>
    node.type === 'image' && node.attrs.alt === 'Imagem A' && node.attrs.width > 250))
  assert.ok((await images.nth(0).boundingBox()).width > before)
  // Re-enable auto mode, then verify the wrapper also becomes full width on mobile.
  await page.evaluate(() => {
    localStorage.setItem('cathub.editor.v1', JSON.stringify({ mode: 'full', autoImageLayout: true, spellcheck: false }))
    window.dispatchEvent(new CustomEvent('cathub:editor-prefs-changed', { detail: { autoImageLayout: true } }))
  })
  await page.setViewportSize({ width: 390, height: 844 })
  const drawer = page.locator('#app-sidebar.sidebar-visible')
  if (await drawer.count()) await drawer.getByRole('button', { name: 'Fechar menu', exact: true }).click()
  await page.waitForFunction(() => {
    const drawer = document.querySelector('#app-sidebar')
    return !drawer || drawer.getBoundingClientRect().right <= 1
  })
  await page.waitForFunction(() => {
    const image = document.querySelector('.cathub-rich-image')
    const editor = document.querySelector('.tiptap-body')
    return image && editor && image.getBoundingClientRect().width > editor.getBoundingClientRect().width * 0.85
  })
  mkdirSync('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/note-images-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1440, height: 1000 })
  const beforeReload = (await request(`/pages/${imageNote.id}`)).page
  assert.equal(beforeReload.content.content.find(node => node.type === 'image').attrs.caption, 'Legenda pesquisável')
  await page.reload()
  await editor.waitFor()
  await page.waitForFunction(() => document.querySelector('.cathub-rich-image figcaption')?.textContent === 'Legenda pesquisável')
  const saved = (await request(`/pages/${imageNote.id}`)).page
  assert.ok(saved.content.content.some(node => node.type === 'image' && node.attrs.width > 250))
  assert.deepEqual(errors, [])
  console.log('Images OK: automatic row, Escape cancels caption, caption search/save/reload, canceled drag, manual resize persistence, full-width mobile images.')
} catch (error) {
  console.error('Save trace:', JSON.stringify(writes))
  if (page) {
    mkdirSync('artifacts', { recursive: true })
    await page.screenshot({ path: 'artifacts/note-recovery-failure.png', fullPage: true }).catch(() => {})
    console.error((await page.locator('body').innerText()).slice(-2500))
  }
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-note-recovery-'))
  rmSync(directory, { recursive: true, force: true })
}
