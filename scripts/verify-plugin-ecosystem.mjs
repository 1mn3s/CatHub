import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const directory = mkdtempSync(join(tmpdir(), 'cathub-eco-browser-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
const base = `http://127.0.0.1:${port}`

const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: {
    ...process.env,
    DATA_DIR: directory,
    CATSTUDY_MODE: 'PERSONAL_LOCAL',
    CATSTUDY_LOCAL_OWNER_ID: '',
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_ORIGIN: base
  },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe']
})

let logs = ''
let browser
server.stdout.on('data', (c) => { logs += c })
server.stderr.on('data', (c) => { logs += c })

try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(logs)
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(ready, logs)

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))

  // 1. Central de Plugins + Gerenciador de Recursos
  await page.goto(base + '/#/plugins')
  await page.getByRole('heading', { name: 'Central de Plugins do Hub', exact: true }).waitFor()
  await page.getByRole('tab', { name: /Todos \(43\)/ }).waitFor()
  await page.getByRole('tab', { name: /Recursos/ }).click()
  await page.getByText(/Catálogo Centralizado de Recursos/).waitFor()

  // 2. Rotas independentes em todas as 7 categorias (lazy loaded)
  const samples = [
    ['catpedia', 'CatPedia'],
    ['catdictionary', 'CatDictionary'],
    ['catastronomy', 'CatAstronomy'],
    ['catcalculator', 'CatCalculator'],
    ['catchemistry', 'CatChemistry'],
    ['catphysics', 'CatPhysics'],
    ['catcyber', 'CatCyber'],
    ['catdatabase', 'CatDatabase'],
    ['catgit', 'CatGit'],
    ['catterminal', 'CatTerminal'],
    ['catpdf', 'CatPDF'],
    ['catdata', 'CatData'],
    ['catcharts', 'CatCharts']
  ]

  for (const [slug, heading] of samples) {
    await page.goto(`${base}/#/plugins/${slug}`)
    await page.getByRole('heading', { name: heading, exact: true }).waitFor({ timeout: 15000 })
  }

  // Test real E2E interaction in CatCalculator (Math.js)
  await page.goto(`${base}/#/plugins/catcalculator`)
  await page.getByRole('button', { name: '= Calcular' }).click()
  await page.getByText('= 1').first().waitFor()

  // Test real E2E interaction in CatData (SQL WASM)
  await page.goto(`${base}/#/plugins/catdata`)
  await page.getByRole('button', { name: /Executar Consulta Analítica/ }).click()
  await page.getByText('Computacao').first().waitFor({ timeout: 15000 })

  mkdirSync('artifacts', { recursive: true })
  await page.goto(base + '/#/plugins')
  await page.screenshot({ path: 'artifacts/plugin-ecosystem-hub.png' })

  assert.deepEqual(pageErrors, [])
  console.log(`Plugin ecosystem E2E OK: 43 plugins, Resource Manager, and ${samples.length} lazy plugin routes verified with zero page errors.`)
} finally {
  if (browser) await browser.close()
  server.kill()
  if (server.exitCode === null) await once(server, 'exit')
  rmSync(directory, { recursive: true, force: true })
}
