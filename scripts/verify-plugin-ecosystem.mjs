import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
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

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  page.setDefaultTimeout(15000)
  page.setDefaultNavigationTimeout(20000)
  page.on('dialog', dialog => dialog.accept())
  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))

  // 1. Central de Plugins limpa: 4 core instalados + catálogo para download com botão "Baixar"
  await page.goto(base + '/#/plugins')
  await page.getByRole('heading', { name: 'Central de Plugins do Hub', exact: true }).waitFor()
  await page.getByRole('tab', { name: /Instalados \(4\)/ }).waitFor()
  await page.getByRole('tab', { name: /Para Baixar/ }).waitFor()

  // 2. Baixar e instalar o plugin comunitário (cat-starter-example) pelo botão "Baixar" + modal de revisão de permissões
  const starterCard = page.locator('article.plugin-card', { hasText: 'CatStarter (Template)' })
  await starterCard.waitFor()
  await starterCard.getByRole('button', { name: 'Baixar' }).click()
  await page.getByRole('heading', { name: 'Instalar CatStarter (Template)', exact: true }).waitFor()
  await page.getByText('Permissões solicitadas pelo manifesto:').waitFor()
  await page.getByRole('button', { name: 'Confirmar e Instalar' }).click()
  console.log('Starter install confirmed via Permission Review Dialog')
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
  console.log('Starter sandbox bridge verified')
  const denied = await frame.locator('body').evaluate(async () => {
    try { await window.CatHub.proxyFetch({ url: 'https://example.com' }); return 'unexpected success' } catch (error) { return error.message }
  })
  assert.match(denied, /network/)

  // 4. Desinstalar plugin cleanly
  await page.getByRole('button', { name: 'Desinstalar' }).click()
  await page.getByRole('heading', { name: 'Central de Plugins do Hub', exact: true }).waitFor()
  await page.getByRole('tab', { name: /Instalados \(4\)/ }).waitFor()

  // Every official suite must install and mount every one of its tools in the opaque sandbox.
  const api = async (path, method = 'GET', body) => {
    const response = await fetch(base + '/api' + path, { method, headers: { origin: base, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    assert.ok(response.ok, `${method} ${path}: ${response.status} ${response.ok ? '' : await response.text()}`)
    return response.json()
  }
  const catalog = (await api('/plugins')).plugins.filter(plugin => plugin.modules?.length)
  assert.equal(catalog.length, 11)
  let tools = 0
  for (const suite of catalog) {
    console.log(`Checking suite ${suite.id}`)
    await api(`/plugins/${suite.id}/install`, 'POST', {})
    await page.goto(base + '/#/plugins/' + suite.id)
    await page.reload()
    const frame = page.frameLocator(`iframe[title="${suite.name}"]`)
    if (suite.modules.length > 1) await frame.getByRole('tablist', { name: 'Ferramentas da suíte' }).waitFor()
    const buttons = frame.locator('.plugin-suite-tabs button')
    assert.equal(await buttons.count(), suite.modules.length)
    for (let index = 0; index < suite.modules.length; index++) {
      console.log(`  Tool ${suite.modules[index].id}`)
      await buttons.nth(index).click()
      await frame.locator('.eco-split, .eco-stack, .hub-card').first().waitFor()
      assert.equal(await frame.getByRole('heading', { name: 'Não foi possível abrir esta ferramenta' }).count(), 0, suite.modules[index].id)
      tools++
    }
  }
  assert.equal(tools, 41)

  // Embedded WASM assets must run inside the actual opaque sandbox, not just in Node tests.
  await page.goto(base + '/#/plugins/catstem?tab=catdatabase')
  await page.reload()
  const sqlFrame = page.frameLocator('iframe[title="CatSTEM"]')
  await sqlFrame.getByRole('button', { name: 'Executar SQL', exact: true }).waitFor()
  await sqlFrame.getByRole('button', { name: 'Executar SQL', exact: true }).click()
  await sqlFrame.getByText('Algoritmos', { exact: true }).waitFor()

  const { PDFDocument, StandardFonts } = createRequire(new URL('../plugins-workspace/package.json', import.meta.url))('pdf-lib')
  const pdf = await PDFDocument.create()
  const pdfPage = pdf.addPage()
  pdfPage.drawText('CatHub plugin PDF fixture', { x: 40, y: 700, font: await pdf.embedFont(StandardFonts.Helvetica) })
  await page.goto(base + '/#/plugins/catdocs?tab=catpdf')
  await page.reload()
  const pdfFrame = page.frameLocator('iframe[title="CatDocs"]')
  await pdfFrame.locator('input[type=file]').first().setInputFiles({ name: 'fixture.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) })
  await pdfFrame.getByRole('button', { name: /Extrair|Nota/ }).first().waitFor()
  await pdfFrame.locator('img').first().waitFor()

  await page.goto(base + '/#/plugins/catmediastudio?tab=catvoice')
  await page.reload()
  const voice = page.frameLocator('iframe[title="CatMediaStudio"]')
  await voice.getByRole('button', { name: 'Gravar áudio (.webm)', exact: true }).click()
  await voice.getByRole('button', { name: 'Parar gravação', exact: true }).waitFor()
  await voice.getByRole('button', { name: 'Parar gravação', exact: true }).click()
  await voice.locator('audio').waitFor()

  // An actual offline calculation can create a note through the permission-checked bridge.
  await page.goto(base + '/#/plugins/catstem?tab=catcalculator')
  await page.reload()
  const calculator = page.frameLocator('iframe[title="CatSTEM"]')
  await calculator.getByPlaceholder('Ex.: det([[1,2],[3,4]]), 5 cm to inch, x = 42, (2+3i)^2').fill('2+3*4')
  await calculator.getByRole('button', { name: '= Calcular', exact: true }).click()
  await calculator.getByText('= 14', { exact: true }).waitFor()
  await calculator.getByRole('button', { name: 'Nota', exact: true }).click()
  await page.getByText(/salva na Biblioteca/).waitFor()
  assert.ok((await api('/pages')).pages.some(note => note.title === 'Cálculos CatCalculator'))

  // Deactivation stops iframe execution; refresh and reactivation preserve the installed package.
  await api('/plugins/catstem', 'PATCH', { enabled: false, config: { 'catcalculator.precision': 4 } })
  assert.ok((await api('/plugins/modules')).modules.filter(module => module.suiteId === 'catstem').every(module => !module.enabled))
  await page.reload()
  await page.getByRole('heading', { name: 'Plugin pausado', exact: true }).waitFor()
  assert.equal(await page.locator('iframe').count(), 0)
  await page.getByRole('button', { name: 'Ativar plugin', exact: true }).click()
  await page.frameLocator('iframe[title="CatSTEM"]').getByRole('tablist', { name: 'Ferramentas da suíte' }).waitFor()
  await page.frameLocator('iframe[title="CatSTEM"]').getByRole('button', { name: '= Calcular', exact: true }).waitFor()
  assert.equal((await api('/plugins/catcalculator')).plugin.config.precision, 4)

  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.equal(await page.frameLocator('iframe[title="CatSTEM"]').locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Plugin content must fit the mobile iframe')
  await page.screenshot({ path: 'artifacts/plugin-suite-mobile.png', fullPage: true })

  mkdirSync('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/plugin-hub-clean-downloadable.png' })

  assert.deepEqual(pageErrors, [])
  console.log('Plugin ecosystem OK: 11 suites / 41 tools, unified sciences, download, sandbox permissions, SQLite WASM, PDF worker, audio recording, calculation -> real note, disabled states, settings and mobile layout.')
} finally {
  if (browser) await browser.close()
  server.kill()
  if (server.exitCode === null) await once(server, 'exit')
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-eco-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
