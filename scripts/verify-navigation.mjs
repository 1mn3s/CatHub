import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const directory = mkdtempSync(join(tmpdir(), 'cathub-navigation-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: {
    ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'),
    CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '',
    HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base
  },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '', browser
server.stdout.on('data', (chunk) => { logs += chunk })
server.stderr.on('data', (chunk) => { logs += chunk })
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(logs)
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.ok(ready, logs)
  const { page: note } = await fetch(base + '/api/pages', {
    method: 'POST', headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Nota de regressão da navegação' })
  }).then((response) => response.json())
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const palette = async (query) => {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('cathub:open-palette')))
    await page.locator('.command-palette-search input').fill(query)
  }
  const central = page.getByRole('heading', { name: 'Central de IA Local', exact: true })
  const openCentral = async () => {
    await page.keyboard.press('Control+,')
    const settings = page.getByRole('dialog', { name: 'Configurações', exact: true })
    await settings.locator('.usm-nav').getByRole('button', { name: 'IA & Nuvem', exact: true }).click()
    await settings.getByRole('tab', { name: 'IA Local (Ollama)', exact: true }).click()
    await settings.getByRole('button', { name: 'Abrir Central de IA Local', exact: true }).click()
    await central.waitFor()
  }
  for (const section of ['studies', 'calendar', 'finance', 'drive-vault', 'plugins']) {
    await page.goto(base + '/#/' + section)
    await page.locator('.header-nav:visible').waitFor()
    await palette(note.title)
    await page.getByRole('option').filter({ hasText: note.title }).first().click()
    await page.locator('.tiptap-body').waitFor()
    assert.equal(new URL(page.url()).hash, '#/library/' + note.id, section)
    await page.getByRole('button', { name: 'Estudos', exact: true }).click()
    await page.locator('.studies-subbar:visible').waitFor()
    await openCentral()
    await page.getByRole('button', { name: 'Voltar', exact: true }).click()
    await page.locator('.studies-subbar:visible').waitFor()
    await openCentral()
    // Hash navigation must dismiss the central, including browser history.
    await page.evaluate(() => { window.location.hash = '#/library' })
    await page.locator('.home-content-grid').waitFor()
    assert.equal(await central.count(), 0)
    await page.goBack()
    await page.locator('.studies-subbar:visible').waitFor()
    await page.goForward()
    await page.locator('.home-content-grid').waitFor()
  }
  for (const [view, label] of [
    ['exercises', 'Exercícios'], ['learning', 'Avaliações e revisões'], ['import', 'Importar e exportar']
  ]) {
    await page.goto(base + '/#/plan?view=' + view)
    const activeSection = page.locator('.curr-sections button[aria-current="page"]')
    await activeSection.filter({ hasText: label }).waitFor()
    assert.ok(new URL(page.url()).hash.includes('view=' + view))
    await page.reload()
    await activeSection.filter({ hasText: label }).waitFor()
  }
  await page.goto(base + '/#/studies')
  await page.locator('.studies-subbar:visible').waitFor()
  await openCentral()
  await palette(note.title)
  await page.getByRole('option').filter({ hasText: note.title }).first().click()
  await page.locator('.tiptap-body').waitFor()
  assert.equal(await central.count(), 0)
  // Creating notes and opening the daily note must also leave the Hub.
  for (const command of ['Nova página', 'Nota de hoje']) {
    await page.getByRole('button', { name: 'Estudos', exact: true }).click()
    await page.locator('.studies-subbar:visible').waitFor()
    await palette(command)
    await page.getByRole('option').filter({ hasText: command }).first().click()
    await page.locator('.tiptap-body').waitFor()
    assert.ok(new URL(page.url()).hash.startsWith('#/library/'))
  }
  const dailyHash = new URL(page.url()).hash
  await page.getByRole('button', { name: 'Estudos', exact: true }).click()
  await page.locator('.studies-subbar:visible').waitFor()
  await palette('Nota de hoje')
  await page.getByRole('option').filter({ hasText: 'Nota de hoje' }).first().click()
  await page.locator('.tiptap-body').waitFor()
  assert.equal(new URL(page.url()).hash, dailyHash)
  assert.deepEqual(errors, [])
  console.log('Navigation OK: notes from all hub sections, central from Studies, hash/Back/Forward, legacy planning tabs and reload.')
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-navigation-'))
  rmSync(directory, { recursive: true, force: true })
}
