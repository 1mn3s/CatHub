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
  const second = await fetch(base + '/api/pages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ title: 'Segundo documento' })
  }).then((r) => r.json())
  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1440 },
    { width: 3840, height: 2160 },
    { width: 390, height: 844 }
  ]) {
    const context = await browser.newContext({ viewport })
    const page = await context.newPage()
    const externalRequests = []
    await context.route('**/*', async (route) => {
      if (
        !route
          .request()
          .url()
          .startsWith(base + '/')
      ) {
        externalRequests.push(route.request().url())
        await route.abort()
      } else await route.continue()
    })
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(base)
    await page.locator('.knowledge-entries').waitFor()
    await page
      .locator('.knowledge-open, .recent-item')
      .filter({ hasText: 'Nota preservada' })
      .first()
      .click()
    const editor = page.getByRole('textbox', { name: 'Conte\u00fado do editor' })
    const mode = page.getByLabel('Modo de visualiza\u00e7\u00e3o', { exact: true })
    const font = page.getByLabel('Tamanho da fonte', { exact: true })
    const viewMenu = page.locator('.editor-view-menu')
    const isViewMenuOpen = () => viewMenu.evaluate((el) => el.hasAttribute('open'))
    const openMobileActions = async () => {
      const mobileTrigger = page.locator('.mobile-header-actions .action-menu-trigger')
      if (
        (await mobileTrigger.isVisible()) &&
        (await mobileTrigger.getAttribute('aria-expanded')) !== 'true'
      ) {
        await mobileTrigger.click()
      }
    }
    const openViewMenu = async () => {
      await openMobileActions()
      if (!(await isViewMenuOpen())) {
        await viewMenu.locator('summary').click()
      }
    }
    await editor.waitFor()
    await openViewMenu()
    assert.equal(await isViewMenuOpen(), true)
    await page.keyboard.press('Escape')
    assert.equal(await isViewMenuOpen(), false, 'View menu must close on Escape')
    await openViewMenu()
    assert.equal(await isViewMenuOpen(), true)
    await page.mouse.click(viewport.width - 24, viewport.height - 80)
    assert.equal(await isViewMenuOpen(), false, 'View menu must close when clicking outside')
    await openViewMenu()
    assert.equal(await mode.inputValue(), 'reading')
    assert.equal(await editor.evaluate((el) => getComputedStyle(el).fontSize), '18px')
    const mainBox = await page.locator('.note-main').boundingBox()
    const reading = await editor.boundingBox()
    if (viewport.width >= 1920) assert.ok(reading.width < mainBox.width * 0.85)
    await mode.selectOption('full')
    const contentBox = await editor.boundingBox()
    const blockControlsWidth = await page.locator('.editor-content').evaluate(
      (el) => parseFloat(getComputedStyle(el).paddingLeft)
    )
    assert.ok(blockControlsWidth <= 44, 'Block controls must keep a compact gutter')
    assert.ok(mainBox.width - contentBox.width - blockControlsWidth < 55, 'Full width must keep only compact gutters besides block controls')
    assert.ok(
      contentBox.height >= mainBox.height - 240,
      `Editor must fill available height (content=${contentBox.height}, main=${mainBox.height})`
    )
    await editor.fill('Edicao preservada ao trocar de abas')
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes('/api/pages/') &&
          ['PATCH', 'PUT'].includes(response.request().method()) &&
          response.ok()
      ),
      page.keyboard.press('Control+s')
    ])
    await page.locator('.data-status-bar').filter({ hasText: /Salvo/ }).waitFor()
    await openViewMenu()
    await mode.selectOption('reading')
    await openViewMenu()
    await font.selectOption('28')
    assert.equal(await editor.evaluate((el) => getComputedStyle(el).fontSize), '28px')
    await openViewMenu()
    await mode.selectOption('focus')
    assert.equal(await page.locator('#app-sidebar').isVisible(), false)
    assert.equal(await page.locator('.right-panel').count(), 0)
    assert.equal(await page.locator('.document-tabs').isVisible(), false)
    await page.reload()
    await page.waitForFunction(
      () =>
        !!document.querySelector('.tiptap-body') ||
        !!document.querySelector('.knowledge-entries') ||
        !!document.querySelector('.home-content-grid')
    )
    const preserved = page
      .locator('.knowledge-open, .recent-item')
      .filter({ hasText: 'Nota preservada' })
      .first()
    if (await preserved.isVisible()) await preserved.click()
    await editor.waitFor()
    await page.waitForFunction(() =>
      document.querySelector('.tiptap-body')?.textContent.includes('Edicao preservada')
    )
    assert.equal(await mode.inputValue(), 'focus')
    assert.equal(await font.inputValue(), '28')
    assert.ok((await editor.textContent()).includes('Edicao preservada'))
    await page.getByRole('button', { name: 'Sair do foco', exact: true }).click()
    await openViewMenu()
    await font.selectOption('14')
    assert.equal(await editor.evaluate((el) => getComputedStyle(el).fontSize), '14px')
    await page.getByTitle('Restaurar fonte de 18px').click()
    assert.equal(await font.inputValue(), '18')
    if (viewport.width >= 1366) {
      await page.locator('.tree-select').filter({ hasText: 'Segundo documento' }).click()
      await page.getByRole('tab', { name: 'Segundo documento', exact: true }).waitFor()
      await editor.fill('Segundo texto tambem salvo')
      await page.getByRole('tab', { name: 'Nota preservada', exact: true }).click()
      await page.waitForFunction(() =>
        document.querySelector('.tiptap-body')?.textContent.includes('Edicao preservada')
      )
      assert.ok((await editor.textContent()).includes('Edicao preservada'))
      await page.getByRole('tab', { name: 'Segundo documento', exact: true }).click()
      await page.waitForFunction(() =>
        document.querySelector('.tiptap-body')?.textContent.includes('Segundo texto')
      )
      assert.ok((await editor.textContent()).includes('Segundo texto'))
      await page.getByRole('button', { name: 'Fechar aba Segundo documento', exact: true }).click()
      await page.waitForFunction(() =>
        document.querySelector('.tiptap-body')?.textContent.includes('Edicao preservada')
      )
      assert.ok((await editor.textContent()).includes('Edicao preservada'))
    }
    await editor.fill(
      Array.from({ length: 150 }, (_, i) => `Linha ${i}: documento longo`).join('\n')
    )
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes('/api/pages/') &&
          ['PATCH', 'PUT'].includes(response.request().method()) &&
          response.ok()
      ),
      page.keyboard.press('Control+s')
    ])
    await page.locator('.data-status-bar').filter({ hasText: /Salvo/ }).waitFor()
    await page.locator('.note-main').evaluate((el) => {
      el.scrollTop = 600
    })
    const toolbar = await page.locator('.editor-toolbar').boundingBox()
    const main = await page.locator('.note-main').boundingBox()
    assert.ok(
      Math.abs(toolbar.y - main.y) < 2,
      'Formatting toolbar must stay fixed while scrolling'
    )
    await editor.focus()
    assert.equal(await editor.evaluate((el) => getComputedStyle(el).boxShadow), 'none')
    assert.equal(await editor.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true
    )
    await page.locator('.note-main').evaluate((el) => {
      el.scrollTop = 0
    })
    await page.screenshot({ path: `artifacts/full-workspace-${viewport.width}-light.png` })
    await openMobileActions()
    await page.getByTitle('Trocar tema').click()
    await page.screenshot({ path: `artifacts/full-workspace-${viewport.width}-dark.png` })
    if (viewport.width <= 780) {
      await openMobileActions()
      await page.getByRole('button', { name: 'Configurações', exact: true }).click()
      const settingsNav = page.locator('.usm-nav')
      await settingsNav.waitFor()
      const navMetrics = await settingsNav.evaluate((el) => ({
        rectWidth: el.getBoundingClientRect().width,
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth
      }))
      assert.ok(
        navMetrics.rectWidth <= viewport.width,
        `Mobile settings nav must fit viewport width (got ${navMetrics.rectWidth}px in ${viewport.width}px)`
      )
      assert.ok(
        navMetrics.scrollWidth > navMetrics.clientWidth,
        'Mobile settings nav must scroll horizontally when categories overflow'
      )
      const rightArrow = page.locator('.usm-nav-scroll-btn.is-right')
      await rightArrow.waitFor({ state: 'visible' })
      await rightArrow.click()
      await page.waitForFunction(() => (document.querySelector('.usm-nav')?.scrollLeft || 0) > 0)
      await page.locator('.usm-nav-scroll-btn.is-left').waitFor({ state: 'visible' })
      const syncTab = page.locator('.usm-nav-item').filter({ hasText: 'Sincronização' })
      await syncTab.scrollIntoViewIfNeeded()
      await syncTab.click()
      await page.locator('.usm-main-head h3').filter({ hasText: 'Sincronização' }).waitFor()
      const syncBox = await syncTab.boundingBox()
      assert.ok(
        syncBox && syncBox.x >= 0 && syncBox.x + syncBox.width <= viewport.width + 2,
        'Selected Sincronização tab must be visible inside mobile viewport'
      )
      await page.getByRole('button', { name: 'Fechar configurações', exact: true }).click()
    }
    assert.deepEqual(externalRequests, [])
    await context.close()
  }
  assert.deepEqual(errors, [])
  assert.equal((await (await fetch(base + '/api/ai/settings')).json()).settings.mode, 'OFF')
  console.log(
    'Full workspace OK: five resolutions, full/reading/focus, 14-28px, persistent preferences, tabs/autosave, sticky toolbar, no horizontal overflow or external requests.'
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
