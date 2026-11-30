import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createServer } from 'node:net'

const directory = mkdtempSync(join(tmpdir(), 'catstudy-access-browser-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
// Exercise the explicit password-only startup path; the default is PERSONAL_LOCAL.
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: {
    ...process.env,
    CATSTUDY_MODE: 'PERSONAL_PASSWORD',
    CATSTUDY_LOCAL_PASSWORD: '',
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
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw Error(logs)
    if (
      await fetch(base + '/api/health')
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.equal((await fetch(base + '/api/pages')).status, 401)
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined
  })
  const errors = []
  mkdirSync('artifacts', { recursive: true })
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } })
    const page = await context.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(() => localStorage.setItem('lm-study-theme', 'dark'))
    await page.goto(base)
    await page.getByRole('heading', { name: 'Biblioteca', exact: true }).waitFor()
    assert.equal(await page.locator('input').count(), 1)
    assert.equal(await page.locator('input[type="password"]').count(), 1)
    assert.equal(await page.locator('#username, #confirm').count(), 0)
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true
    )
    await page.screenshot({ path: `artifacts/local-access-${width}.png`, fullPage: true })
    await page.getByLabel('Senha de acesso').fill('wrong')
    await page.getByRole('button', { name: 'Abrir biblioteca' }).click()
    await page.getByRole('alert').filter({ hasText: 'Senha incorreta.' }).waitFor()
    await page.getByLabel('Senha de acesso').fill('catstudy')
    await page.getByLabel('Senha de acesso').press('Enter')
    await page.getByRole('heading', { name: 'Sua biblioteca' }).waitFor()
    assert.equal(await page.evaluate(async () => (await fetch('/api/pages')).status), 200)
    await page.reload()
    await page.getByRole('heading', { name: 'Sua biblioteca' }).waitFor()
    await page.locator('.topbar button[title="Configurações"]').click()
    await page.getByRole('button', { name: 'Bloquear biblioteca' }).click()
    await page.getByRole('heading', { name: 'Biblioteca', exact: true }).waitFor()
    assert.equal(await page.evaluate(async () => (await fetch('/api/pages')).status), 401)
    await page.reload()
    await page.getByLabel('Senha de acesso').waitFor()
    await context.close()
  }
  assert.deepEqual(errors, [])
  console.log(
    'Local access OK: default password, one field, no registration, wrong-password feedback, protected APIs, persistent unlock and lock on desktop/mobile.'
  )
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-access-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
