import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

// Ensure starter plugin package is built in plugins-workspace/dist-packages
execFileSync(process.execPath, ['plugins-workspace/scripts/build-plugins.mjs', '--all'], {
  stdio: 'inherit'
})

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

  // 1. Central de Plugins limpa: 4 core instalados + catálogo para download com botão "Baixar"
  await page.goto(base + '/#/plugins')
  await page.getByRole('heading', { name: 'Central de Plugins do Hub', exact: true }).waitFor()
  await page.getByRole('tab', { name: /Instalados \(4\)/ }).waitFor()
  await page.getByRole('tab', { name: /Para Baixar/ }).waitFor()

  // 2. Baixar e instalar o plugin comunitário (cat-starter-example) pelo botão "Baixar"
  const starterCard = page.locator('article.plugin-card', { hasText: 'CatStarter (Template)' })
  await starterCard.waitFor()
  await starterCard.getByRole('button', { name: 'Baixar' }).click()
  await page.getByText(/baixado, verificado \(SHA-256\) e instalado com sucesso/).waitFor({ timeout: 10000 })

  // 3. Abrir o plugin instalado dentro do iframe sandbox e criar uma Nota real via ponte window.CatHub
  await starterCard.getByRole('button', { name: /Abrir Starter/ }).click()
  await page.getByText(/Executando em Sandbox Isolado/).waitFor({ timeout: 10000 })
  const frame = page.frameLocator('iframe[title="CatStarter (Template)"]')
  await frame.getByText(/Conectado ao CatHub/).waitFor({ timeout: 10000 })
  await frame.getByRole('button', { name: 'Salvar na Biblioteca de Notas' }).click()
  await frame.getByText(/Nota criada com sucesso/).waitFor({ timeout: 10000 })

  // Confirmar no banco real do CatHub que a nota foi criada pela ponte sandbox
  const pagesRes = await fetch(base + '/api/pages')
  const pagesData = await pagesRes.json()
  assert.ok(pagesData.pages.some((p) => p.title === 'Ideia de Plugin CatHub'))

  // 4. Desinstalar plugin cleanly
  await page.getByRole('button', { name: 'Desinstalar' }).click()
  await page.getByRole('heading', { name: 'Central de Plugins do Hub', exact: true }).waitFor()
  await page.getByRole('tab', { name: /Instalados \(4\)/ }).waitFor()

  mkdirSync('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/plugin-hub-clean-downloadable.png' })

  assert.deepEqual(pageErrors, [])
  console.log('Clean Core + Downloadable Sandboxed Plugin E2E OK: download, SHA-256 install, iframe postMessage bridge -> real SQLite note, and uninstall verified with zero errors.')
} finally {
  if (browser) await browser.close()
  server.kill()
  if (server.exitCode === null) await once(server, 'exit')
  rmSync(directory, { recursive: true, force: true })
}
