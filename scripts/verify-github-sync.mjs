import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const root = mkdtempSync(join(tmpdir(), 'cathub-verify-github-sync-'))
const children = []

async function startNode(name, extraEnv = {}) {
  const dataDir = join(root, name, 'data')
  mkdirSync(dataDir, { recursive: true })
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
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base,
      ...extraEnv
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
  return { base, request }
}

let browser
try {
  const ui = await startNode('ui', { CATHUB_GITHUB_CLIENT_ID: 'Iv1.testclientid' })

  // Verify legacy sync endpoints stay disabled by default
  const legacySync = await ui.request('/sync/now', 'POST', {})
  assert.equal(legacySync.status, 409)
  assert.equal(legacySync.data.code, 'LEGACY_SYNC_DISABLED')

  const statusRes = await ui.request('/github-sync/status')
  assert.equal(statusRes.status, 200)
  assert.equal(statusRes.data.available, true)
  assert.equal(statusRes.data.authenticated, false)

  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const legacyApiCalls = []
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ui.base) return route.abort()
    if (url.pathname.startsWith('/api/folder-sync/') || url.pathname.startsWith('/api/sync/')) {
      legacyApiCalls.push(url.pathname)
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

  const panel = page.locator('.ghs-panel')
  await panel.getByRole('heading', { name: 'Sincronização com GitHub' }).waitFor()
  await panel.getByRole('button', { name: 'Conectar ao GitHub', exact: true }).waitFor()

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

  assert.deepEqual(legacyApiCalls, [])
  assert.deepEqual(errors, [])
  console.log('verify-github-sync passed')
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
