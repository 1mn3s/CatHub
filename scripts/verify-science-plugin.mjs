import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createServer } from 'node:net'
import { chromium } from 'playwright'

// Run after npm run build and npm --prefix plugins-workspace run build:all.
const directory = mkdtempSync(join(tmpdir(), 'cathub-science-browser-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, DATA_DIR: directory, CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base },
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
let logs = ''
server.stdout.on('data', chunk => { logs += chunk })
server.stderr.on('data', chunk => { logs += chunk })
let browser
try {
  let ready = false
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(logs)
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.ok(ready, logs)
  const api = async (path, method = 'GET', body) => {
    const response = await fetch(base + '/api' + path, { method, headers: { origin: base, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    assert.ok(response.ok, `${method} ${path}: ${response.status}`)
    return response.json()
  }
  await api('/plugins/catstem/install', 'POST', {})
  const { plugins, modules } = await api('/plugins')
  const suite = plugins.find(plugin => plugin.id === 'catstem')
  assert.equal(suite.modules.length, 15)
  assert.ok(!plugins.some(plugin => ['catsciencelab', 'catcosmos', 'catatlas', 'catdatastudio'].includes(plugin.id)))
  assert.equal(modules.find(module => module.id === 'catresearch').suiteId, 'catknowledge')
  assert.equal(modules.find(module => module.id === 'cateconomy').suiteId, 'catmarkets')

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  // Tool mounting and offline calculations do not need remote map tiles or APIs.
  await page.route('https://**/*', route => route.abort())
  await page.goto(base + '/#/plugins/catstem')
  const frame = page.frameLocator('iframe[title="CatSTEM"]')
  await frame.getByRole('tablist', { name: 'Ferramentas da suíte' }).waitFor()
  assert.equal(await frame.locator('.plugin-suite-tabs button').count(), 15)
  for (const module of suite.modules) {
    const tab = frame.getByRole('tab', { name: module.shortName, exact: false })
    await tab.click()
    await frame.locator('.plugin-suite-toolhead strong').filter({ hasText: module.name }).waitFor()
    await frame.locator('.plugin-suite-view .eco-stack, .plugin-suite-view .eco-split, .plugin-suite-view .hub-card').first().waitFor()
    assert.equal(await frame.getByRole('heading', { name: 'Não foi possível abrir esta ferramenta' }).count(), 0, module.id)
    console.log(`Science tool mounted: ${module.id}`)
  }

  await page.goto(base + '/#/plugins/catstem?tab=catdatabase')
  await frame.getByRole('button', { name: 'Executar SQL', exact: true }).click()
  await frame.getByText('Algoritmos', { exact: true }).waitFor()
  await page.goto(base + '/#/plugins/catstem?tab=catcalculator')
  await frame.getByPlaceholder('Ex.: det([[1,2],[3,4]]), 5 cm to inch, x = 42, (2+3i)^2').fill('2+3*4')
  await frame.getByRole('button', { name: '= Calcular', exact: true }).click()
  await frame.getByText('= 14', { exact: true }).waitFor()
  await frame.getByRole('button', { name: 'Nota', exact: true }).click()
  await page.getByText(/salva na Biblioteca/).waitFor()
  assert.ok((await api('/pages')).pages.some(note => note.title === 'Cálculos CatCalculator'))

  for (const [legacyId, moduleId] of Object.entries({ catsciencelab: 'catchemistry', catcosmos: 'catastronomy', catatlas: 'catmaps', catdatastudio: 'catdata' })) {
    await page.goto(base + '/#/plugins/' + legacyId)
    await page.reload()
    const module = suite.modules.find(module => module.id === moduleId)
    await frame.locator('.plugin-suite-toolhead strong').filter({ hasText: module.name }).waitFor()
  }
  await page.goto(base + '/#/plugins/catstem?tab=catcalculator')
  await page.reload()
  await frame.getByRole('button', { name: '= Calcular', exact: true }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await frame.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  mkdirSync('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/science-plugin-mobile.png', fullPage: true })
  await api('/plugins/catstem', 'PATCH', { enabled: false })
  await page.reload()
  await page.getByRole('heading', { name: 'Plugin pausado', exact: true }).waitFor()
  assert.equal(await page.locator('iframe').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Unified science plugin OK: 15 tools, SQL/WASM, calculation to note, legacy bookmarks, mobile layout and deactivation.')
} finally {
  if (browser) await browser.close()
  server.kill()
  if (server.exitCode === null) await once(server, 'exit')
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-science-browser-'))
  rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
