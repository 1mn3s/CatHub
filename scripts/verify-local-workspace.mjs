import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createServer } from 'node:net'
import Database from 'better-sqlite3'
import { migrate, migrations } from '../server/dist/persistence/migrations/index.js'

const directory = mkdtempSync(join(tmpdir(), 'catstudy-local-browser-'))
const db = new Database(join(directory, 'study-hub.sqlite'))
migrate(db, migrations.slice(0, 6))
db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(
  'existing-owner',
  'Meu perfil',
  'preserved-hash',
  'date'
)
db.prepare('INSERT INTO pages VALUES(?,?,?,?,?,?,?,?,?,?)').run(
  'existing-note',
  'existing-owner',
  null,
  'Nota preservada',
  JSON.stringify({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Conteúdo anterior' }] }]
  }),
  'Conteúdo anterior',
  '["legacy-tag"]',
  0,
  new Date().toISOString(),
  new Date().toISOString()
)
db.close()
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: {
    ...process.env,
    CATSTUDY_MODE: 'PERSONAL_LOCAL',
    CATSTUDY_LOCAL_OWNER_ID: '',
    DATA_DIR: directory,
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_ORIGIN: base
  },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '',
  browser
server.stdout.on('data', (chunk) => {
  logs += chunk
})
server.stderr.on('data', (chunk) => {
  logs += chunk
})
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(logs)
    try {
      ready = (await fetch(base + '/api/health')).ok
    } catch {}
    if (ready) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.ok(ready)
  const status = await (await fetch(base + '/api/auth/status')).json()
  assert.equal(status.user.id, 'existing-owner')
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined
  })
  const errors = []
  mkdirSync('artifacts', { recursive: true })
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 }
  ]) {
    const context = await browser.newContext({ viewport })
    const page = await context.newPage()
    const aiRequests = []
    const externalRequests = []
    await context.route("**/*", async (route) => {
      if (!route.request().url().startsWith(base + "/")) {
        externalRequests.push(route.request().url())
        await route.abort()
      } else await route.continue()
    })
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('request', (request) => {
      if (request.url().includes('/api/ai/')) aiRequests.push(request.url())
    })
    await page.goto(base)
    await page.locator('.home-content-grid').waitFor()
    assert.equal(await page.locator('.tag-cloud,.note-tags,.ai-launcher').count(), 0)
    if (viewport.width === 1440) {
      const explorer = page.getByRole('separator', { name: 'Largura do explorador' })
      await explorer.focus()
      await page.keyboard.press('ArrowRight')
      assert.equal(Math.round((await page.locator('#app-sidebar').boundingBox()).width), 290)
      const box = await explorer.boundingBox()
      await page.mouse.move(box.x + 2, box.y + 100)
      await page.mouse.down()
      await page.mouse.move(box.x + 42, box.y + 100)
      await page.mouse.up()
      assert.equal(Math.round((await page.locator('#app-sidebar').boundingBox()).width), 330)
      await page.getByRole('button', { name: 'Ocultar explorador' }).click()
      assert.equal(Math.round((await page.locator('#app-sidebar').boundingBox()).width), 64)
      await page.keyboard.press('Control+p')
      await page.locator('[data-global-search]').waitFor({ state: 'visible' })
      await page.waitForFunction(() => document.activeElement?.matches('[data-global-search]'))
      assert.equal(await page.locator('[data-global-search]').evaluate((el) => el === document.activeElement), true)
    }
    await page.locator('.recent-item').first().click()
    const editor = page.getByRole('textbox', { name: 'Conte\u00fado do editor' })
    await editor.waitFor()
    assert.equal(await page.locator('.right-panel').count(), 0)
    assert.equal(await page.locator('.editor-ai-actions').count(), 0)
    await editor.fill('Texto salvo sem etiquetas visiveis')
    await page.keyboard.press('Control+s')
    await page.getByText('Salvo', { exact: true }).waitFor()
    const saved = (await (await fetch(base + '/api/pages/existing-note')).json()).page
    assert.deepEqual(saved.tags, ['legacy-tag'])
    assert.ok(saved.plainText.includes('Texto salvo'))
    const appearance = await editor.evaluate((element) => {
      const css = getComputedStyle(element)
      return { border: css.borderTopWidth, outline: css.outlineStyle, focus: css.boxShadow }
    })
    assert.equal(appearance.border, '0px')
    assert.equal(appearance.outline, 'none')
    assert.equal(appearance.focus, 'none')
    assert.deepEqual(aiRequests, [])
    if (viewport.width === 1440) {
      await page.getByTitle('Detalhes da p\u00e1gina').click()
      const details = page.getByRole('separator', { name: 'Largura dos detalhes' })
      await details.focus()
      await page.keyboard.press('ArrowLeft')
      assert.equal(Math.round((await page.locator('#note-details').boundingBox()).width), 302)
      await page.getByRole('button', { name: 'Fixar na biblioteca', exact: true }).click()
      await page.getByText('Salvo', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Favoritos', exact: true }).click()
      await page.locator('.tree-select').filter({ hasText: 'Nota preservada' }).waitFor()
      await page.getByTitle('Fechar detalhes').click()
      assert.equal(await page.locator('#note-details').count(), 0)
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: `artifacts/local-workspace-${viewport.width}-light.png`, fullPage: true })
    await page.getByTitle('Trocar tema').click()
    await page.screenshot({ path: `artifacts/local-workspace-${viewport.width}-dark.png`, fullPage: true })
    await page.reload()
    await page.waitForFunction(
      () =>
        !!document.querySelector('.tiptap-body') || !!document.querySelector('.home-content-grid')
    )
    if (viewport.width === 1440) {
      assert.equal(Math.round((await page.locator('#app-sidebar').boundingBox()).width), 330)
    }
    if (await page.locator('.recent-item').first().isVisible()) {
      await page.locator('.recent-item').first().click()
    }
    await editor.waitFor()
    assert.ok((await editor.textContent()).includes('Texto salvo'))
    assert.deepEqual(aiRequests, [])
    assert.deepEqual(externalRequests, [])
    await context.close()
  }
  assert.deepEqual(errors, [])
  assert.equal((await (await fetch(base + '/api/ai/settings')).json()).settings.mode, 'OFF')
  console.log(
    'Local workspace OK: legacy tags retained, autosave/reload, AI silent, borderless focus, desktop/mobile and light/dark.'
  )
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-local-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
