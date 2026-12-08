import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const root = mkdtempSync(join(tmpdir(), 'cathub-verify-folder-sync-'))
const children = []

async function startNode(name) {
  const dataDir = join(root, name, 'data')
  const parent = join(root, name, 'drive')
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(parent, { recursive: true })
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = socket.address().port
  await new Promise((r) => socket.close(r))
  const base = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['server/dist/index.js'], {
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      UPLOAD_DIR: join(dataDir, 'uploads'),
      CATSTUDY_MODE: 'PERSONAL_LOCAL',
      CATSTUDY_LOCAL_OWNER_ID: '',
      CATHUB_FOLDER_SYNC_INTERVAL_MS: '800',
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base
    },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  children.push(child)
  let logs = ''
  child.stdout.on('data', (chunk) => {
    logs += chunk
  })
  child.stderr.on('data', (chunk) => {
    logs += chunk
  })
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw Error(logs)
    try {
      if ((await fetch(base + '/api/health')).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(base + '/api' + path, {
      method,
      headers: { origin: base, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
    const data = await response.json().catch(() => ({}))
    return { status: response.status, data }
  }
  return { base, parent, folder: join(parent, 'CatHub Notas'), request }
}

function copyFolder(from, to) {
  cpSync(from.folder, to.folder, { recursive: true, force: false })
}

const doc = (text) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
})

let browser
try {
  const ui = await startNode('ui')
  const peer = await startNode('peer')

  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await context.addInitScript(
    "Object.defineProperty(navigator, 'onLine', { get: function () { return false } })"
  )
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ui.base) return route.abort()
    if (url.pathname === '/api/folder-sync/pick') {
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ path: ui.parent })
      })
    }
    return route.continue()
  })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)

  await page.goto(ui.base + '/#/library')
  await page.getByRole('button', { name: 'Configurações', exact: true }).click()
  await page.getByRole('button', { name: 'Sincronização', exact: true }).click()

  const panel = page.locator('.folder-sync-card')
  assert.equal(
    await panel.locator('input[type=email],input[type=password],input[type=url]').count(),
    0
  )
  assert.equal(await panel.getByText(/Supabase|SMTP|código recebido/).count(), 0)

  // Step 1 -> 2 -> 3 short wizard
  await panel.getByRole('button', { name: 'Escolher pasta', exact: true }).click()
  await panel.getByText('Nova biblioteca será criada').waitFor()
  await panel.getByLabel('Sincronizar imagens, PDFs e anexos das notas').check()

  const firstSync = page.waitForResponse(
    (r) => r.url().endsWith('/folder-sync/now') && r.status() === 200
  )
  await panel.getByRole('button', { name: 'Conectar e ativar', exact: true }).click()
  await firstSync
  await panel.getByRole('button', { name: 'Pausar sincronização automática', exact: true }).waitFor()

  const uiStatus = (await ui.request('/folder-sync/status')).data
  assert.equal(uiStatus.targetDir, ui.folder)
  assert.equal(uiStatus.backendAutoSyncActive, true)
  assert.equal(uiStatus.syncAttachments, true)

  await page.getByRole('button', { name: 'Fechar configurações', exact: true }).click()

  // Simulate hidden window: backend scheduler must still pull remote note automatically!
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden'
    })
    document.dispatchEvent(new Event('visibilitychange'))
  })

  copyFolder(ui, peer)
  assert.equal(
    (await peer.request('/folder-sync/config', 'PUT', { targetDir: peer.parent })).status,
    200
  )
  const remoteNote = (
    await peer.request('/pages', 'POST', {
      title: 'Recebida em segundo plano',
      content: doc('Sincronizada com a janela oculta')
    })
  ).data.page
  assert.equal((await peer.request('/folder-sync/now', 'POST', {})).status, 200)
  copyFolder(peer, ui)

  let receivedInBackground = false
  for (let i = 0; i < 25; i++) {
    const res = await ui.request('/pages/' + remoteNote.id)
    if (res.status === 200 && res.data.page?.title === 'Recebida em segundo plano') {
      receivedInBackground = true
      break
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  assert.equal(
    receivedInBackground,
    true,
    'Backend auto-sync must receive remote notes even when the browser window is hidden'
  )

  // Pause auto-sync briefly to create a deterministic conflict and test the conflict comparison dialog
  await ui.request('/folder-sync/config', 'PUT', { enabled: false })
  await ui.request('/pages/' + remoteNote.id, 'PATCH', {
    content: doc('Edição local no computador A')
  })
  await peer.request('/pages/' + remoteNote.id, 'PATCH', {
    content: doc('Edição concorrente no computador B')
  })
  await ui.request('/folder-sync/now', 'POST', {})
  await peer.request('/folder-sync/now', 'POST', {})
  copyFolder(peer, ui)
  const conflictSync = await ui.request('/folder-sync/now', 'POST', {})
  assert.equal(conflictSync.status, 200)
  assert.equal(conflictSync.data.conflicts, 1)

  await page.getByRole('button', { name: 'Configurações', exact: true }).click()
  await page.getByRole('button', { name: 'Sincronização', exact: true }).click()
  await panel.getByRole('button', { name: 'Comparar e recuperar versões', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: 'Comparar e recuperar conflitos' })
  await dialog.waitFor()
  await dialog.getByRole('button', { name: 'Salvar conflito como cópia', exact: true }).click()
  await dialog.getByText('Nenhum conflito pendente de revisão.').waitFor()
  await dialog.getByRole('button', { name: 'Concluir', exact: true }).click()

  // Mobile layout check (resizing down while Sincronização is selected must keep it visible)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(150)
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true
  )
  const syncTabBox = await page.locator('.usm-nav-item.active').boundingBox()
  assert.ok(
    syncTabBox && syncTabBox.x >= 0 && syncTabBox.x + syncTabBox.width <= 392,
    `Selected Sincronização tab must stay visible after resize (got ${JSON.stringify(syncTabBox)})`
  )
  assert.deepEqual(errors, [])
  console.log('verify-folder-sync passed')
} finally {
  if (browser) await browser.close()
  for (const child of children) {
    if (child.exitCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
  }
  assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep))
  rmSync(root, { recursive: true, force: true })
}
