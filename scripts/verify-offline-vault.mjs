import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const root = mkdtempSync(join(tmpdir(), 'cathub-vault-browser-'))
const backupRoot = mkdtempSync(join(tmpdir(), 'cathub-backup-browser-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
let server, browser, page, logs = ''
const start = async () => {
  server = spawn(process.execPath, ['server/dist/index.js'], {
    env: { ...process.env, DATA_DIR: root, UPLOAD_DIR: join(root, 'uploads'), CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: ' ', HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base },
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
  })
  server.stdout.on('data', chunk => { logs += chunk })
  server.stderr.on('data', chunk => { logs += chunk })
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw Error(logs)
    try { if ((await fetch(base + '/api/health')).ok) return } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw Error('Server did not start: ' + logs)
}
const stop = async () => {
  if (server?.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited }
}
const request = async (path, body) => {
  const response = await fetch(base + '/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { origin: base, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  assert.ok(response.ok, `${path}: ${response.status} ${await response.clone().text()}`)
  return response.json()
}
const screenshot = async name => {
  mkdirSync('artifacts/offline-vault', { recursive: true })
  await page.screenshot({ path: `artifacts/offline-vault/${name}.png`, fullPage: true, animations: 'disabled' })
}
const secret = 'Segredo offline 96395'
try {
  await start()
  const note = (await request('/pages', { title: 'Nota offline', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: secret }] }] } })).page
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  // No internet connections are available to the application in this test.
  await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort())
  page = await context.newPage()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/#/library/' + note.id)
  await page.locator('.tiptap').waitFor()
  assert.ok((await page.locator('.tiptap').innerText()).includes(secret))
  await page.evaluate(async () => {
    localStorage.setItem('cathub.scratchpad.v1', 'BROWSER-PRIVATE-SCRATCH-96395')
    const request = indexedDB.open('cathub-unsaved-drafts-v1', 1)
    await new Promise((resolve, reject) => {
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('drafts')) request.result.createObjectStore('drafts', { keyPath: 'id' }) }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const tx = request.result.transaction('drafts', 'readwrite')
        tx.objectStore('drafts').put({ id: 'browser-draft-fixture', patch: { title: 'BROWSER-PRIVATE-DRAFT-96395' }, savedAt: Date.now() })
        tx.oncomplete = () => { request.result.close(); resolve() }
      }
    })
  })
  await page.getByRole('button', { name: 'Configurações', exact: true }).click()
  await page.getByRole('button', { name: 'Segurança & Senha', exact: true }).click()
  await page.getByLabel('Senha mestra', { exact: true }).fill('browser-offline-password-123456')
  await page.getByLabel('Confirmar senha mestra', { exact: true }).fill('browser-offline-password-123456')
  await page.getByRole('button', { name: 'Ativar cofre offline', exact: true }).click()
  await page.getByLabel('Chave de recuperação offline').waitFor()
  const recoveryKey = await page.getByLabel('Chave de recuperação offline').inputValue()
  assert.match(recoveryKey, /^[a-f0-9]{64}$/)
  assert.equal(existsSync(join(root, 'study-hub.sqlite')), false)
  assert.equal(readFileSync(join(root, 'study-hub.sqlite.vault')).includes(Buffer.from(secret)), false)
  await page.waitForFunction(() => localStorage.getItem('cathub.scratchpad.v1')?.includes('cathub-browser-v1'))
  assert.equal((await page.evaluate(() => localStorage.getItem('cathub.scratchpad.v1'))).includes('BROWSER-PRIVATE-SCRATCH-96395'), false)
  const draft = await page.evaluate(async () => {
    const open = indexedDB.open('cathub-unsaved-drafts-v1', 1)
    return new Promise((resolve, reject) => {
      open.onsuccess = () => { const req = open.result.transaction('drafts', 'readonly').objectStore('drafts').get('browser-draft-fixture'); req.onsuccess = () => { open.result.close(); resolve(req.result) }; req.onerror = () => reject(req.error) }
    })
  })
  assert.equal(JSON.stringify(draft).includes('BROWSER-PRIVATE-DRAFT-96395'), false)
  const backup = await request('/backup')
  assert.equal(backup.format, 'cathub-offline-encrypted')
  assert.equal(JSON.stringify(backup).includes(secret), false)
  await page.getByRole('button', { name: 'Dados & Backup', exact: true }).click()
  assert.equal(await page.getByLabel('Caminho da pasta de backup').inputValue(), '')
  await page.getByLabel('Caminho da pasta de backup').fill(backupRoot)
  await page.getByRole('button', { name: 'Criar e verificar cópia agora', exact: true }).click()
  await page.getByText(/Cópia criada e verificada:/).waitFor()
  await page.getByRole('button', { name: 'Verificar integridade', exact: true }).first().click()
  await page.getByText(/Integridade verificada: 1 nota/).waitFor()
  await page.getByRole('button', { name: 'Ativar cópias a cada hora', exact: true }).click()
  await page.getByText(/Cópia criada e verificada:/).waitFor()
  const protection = await request('/backup/mirror')
  assert.equal(protection.config.autoMinutes, 60)
  assert.equal(protection.safety.sameVolume, true)
  assert.ok(protection.safety.lastVerifiedAt)
  assert.ok(protection.versions.every(version => version.verifiedAt))
  await screenshot('backup-protection')
  await page.getByRole('button', { name: 'Segurança & Senha', exact: true }).click()
  await page.getByRole('button', { name: 'Bloquear cofre agora', exact: true }).click()
  await page.getByRole('heading', { name: 'Cofre local', exact: true }).waitFor()
  await screenshot('locked-desktop')
  assert.equal((await fetch(base + '/api/pages')).status, 423)
  await page.getByLabel('Senha mestra', { exact: true }).fill('wrong-password')
  await page.getByRole('button', { name: 'Desbloquear cofre', exact: true }).click()
  await page.getByRole('alert').waitFor()
  await page.getByLabel('Senha mestra', { exact: true }).fill('browser-offline-password-123456')
  await page.getByRole('button', { name: 'Desbloquear cofre', exact: true }).click()
  await page.locator('.tiptap').waitFor()
  assert.ok((await page.locator('.tiptap').innerText()).includes(secret))
  // A real backend restart must start locked and must not recreate plaintext SQLite.
  await stop(); await start(); await page.reload()
  await page.getByRole('heading', { name: 'Cofre local', exact: true }).waitFor()
  assert.equal(existsSync(join(root, 'study-hub.sqlite')), false)
  await page.setViewportSize({ width: 390, height: 844 })
  await screenshot('locked-mobile')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.getByLabel('Usar chave de recuperação offline').check()
  await page.getByLabel('Chave de recuperação', { exact: true }).fill(recoveryKey)
  await page.getByRole('button', { name: 'Desbloquear cofre', exact: true }).click()
  await page.locator('.tiptap').waitFor()
  assert.ok((await page.locator('.tiptap').innerText()).includes(secret))
  const scan = dir => { for (const entry of readdirSync(dir, { withFileTypes: true })) { const path = join(dir, entry.name); if (entry.isDirectory()) scan(path); else assert.equal(readFileSync(path).includes(Buffer.from(secret)), false, path) } }
  scan(root)
  assert.deepEqual(errors, [])
  console.log('Offline vault OK: browser activation, encrypted drafts, password/recovery, verified backup creation, hourly schedule, same-volume warning and real offline restart.')
} catch (error) {
  if (page) await screenshot('failure')
  throw error
} finally {
  await browser?.close(); await stop()
  assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep + 'cathub-vault-browser-'))
  rmSync(root, { recursive: true, force: true })
  assert.ok(resolve(backupRoot).startsWith(resolve(tmpdir()) + sep + 'cathub-backup-browser-'))
  rmSync(backupRoot, { recursive: true, force: true })
}
