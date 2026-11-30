import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const directory = mkdtempSync(join(tmpdir(), 'cathub-hub-browser-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, DATA_DIR: directory, CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base },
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
  const feed = await fetch(base + '/api/calendar/feeds', {
    method: 'POST',
    headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Agenda de teste', url: 'https://example.com/calendar.ics', skipSync: true })
  })
  assert.equal(feed.status, 201)
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  let finishSync
  const syncStarted = new Promise((resolve) => {
    page.route('**/api/calendar/sync-all', async (route) => {
      resolve()
      await new Promise((finish) => { finishSync = finish })
      await route.fulfill({ json: { results: [] } })
    })
  })
  await page.goto(base + '/#/calendar')
  await syncStarted
  await page.getByRole('button', { name: 'Sincronizando…', exact: true }).waitFor()
  const search = page.getByPlaceholder('Buscar evento ou local…')
  const filtered = page.waitForResponse((response) => response.url().includes('/api/calendar/events?') && response.url().includes('q=prova'))
  await search.fill('prova')
  await filtered
  finishSync()
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === 'Sincronizar' && !button.disabled))
  assert.equal(await search.inputValue(), 'prova')

  // Older searches must never overwrite the current result when responses arrive out of order.
  let releaseOld
  const oldStarted = new Promise((resolve) => {
    page.route('**/api/calendar/events?**', async (route) => {
      const query = new URL(route.request().url()).searchParams.get('q')
      if (query !== 'antiga') return route.continue()
      resolve()
      await new Promise((finish) => { releaseOld = finish })
      await route.fulfill({ json: { events: [{ id: 'stale', feedId: 'stale', feedName: 'Teste', feedColor: '#3b82f6', feedProvider: 'ical', uid: 'stale', title: 'Resultado antigo indevido', description: '', location: '', url: '', startAt: new Date().toISOString(), endAt: new Date().toISOString(), allDay: false, status: '', recurrenceRule: null }] } })
    })
  })
  await search.fill('antiga')
  await oldStarted
  const latest = page.waitForResponse((response) => response.url().includes('/api/calendar/events?') && response.url().includes('q=nova'))
  await search.fill('nova')
  await latest
  const oldResponse = page.waitForResponse((response) => response.url().includes('q=antiga'))
  releaseOld()
  await oldResponse
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await page.getByText('Resultado antigo indevido', { exact: true }).count(), 0)
  mkdirSync('artifacts', { recursive: true })
  const headings = { plugins: 'Central de Plugins do Hub', studies: 'Painel de aprendizagem', finance: 'Gestão Financeira', 'drive-vault': 'Cofre Google Drive' }
  for (const [route, heading] of Object.entries(headings)) {
    await page.goto(base + '/#/' + route)
    await page.getByRole('heading', { name: heading, exact: route !== 'drive-vault' }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, route)
    await page.screenshot({ path: `artifacts/hub-${route}.png` })
  }
  assert.deepEqual(errors, [])
  console.log('Hub plugins OK: real API/SQLite, calendar sync survives filter changes, stale results ignored, plugin/studies/finance/vault routes render.')
} finally {
  if (browser) await browser.close()
  server.kill()
  if (server.exitCode === null) await once(server, 'exit')
  rmSync(directory, { recursive: true, force: true })
}
