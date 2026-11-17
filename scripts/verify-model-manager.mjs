import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

const directory = mkdtempSync(join(tmpdir(), 'catstudy-model-browser-'))
let calls = 0,
  pulls = 0,
  slow = true,
  failed = false
const installed = new Map([['fixture:tiny', 1000]])
const digest = 'sha256:' + 'a'.repeat(64)
const fixture = createServer(async (req, res) => {
  calls++
  if (failed) {
    res.writeHead(500).end()
    return
  }
  if (req.url === '/api/version') {
    res.end(JSON.stringify({ version: 'fixture-1' }))
    return
  }
  if (req.url === '/api/tags') {
    res.end(JSON.stringify({ models: [...installed].map(([name, size]) => ({ name, size })) }))
    return
  }
  if (req.url === '/api/ps') {
    res.end(JSON.stringify({ models: [] }))
    return
  }
  let text = ''
  for await (const chunk of req) text += chunk
  const body = JSON.parse(text)
  if (req.url === '/api/pull') {
    pulls++
    res.setHeader('content-type', 'application/x-ndjson')
    res.write(
      JSON.stringify({ status: 'pulling layer', digest, completed: 250, total: 1000 }) + '\n'
    )
    if (slow) return
    installed.set(body.model, 1000)
    res.end(JSON.stringify({ status: 'success', digest, completed: 1000, total: 1000 }) + '\n')
    return
  }
  if (req.url === '/api/delete') {
    installed.delete(body.model)
    res.end()
    return
  }
  res.writeHead(404).end()
})
fixture.listen(0, '127.0.0.1')
await once(fixture, 'listening')
const endpoint = `http://127.0.0.1:${fixture.address().port}`
const reserve = createServer().listen(0, '127.0.0.1')
await once(reserve, 'listening')
const port = reserve.address().port
await new Promise((resolve) => reserve.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: {
    ...process.env,
    DATA_DIR: directory,
    CATSTUDY_MODE: 'PERSONAL_LOCAL',
    CATSTUDY_LOCAL_OWNER_ID: '',
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_ORIGIN: base,
    CATSTUDY_AI_ENDPOINTS: endpoint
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
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(logs)
    try {
      ready = (await fetch(base + '/api/health')).ok
    } catch {}
    if (ready) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.ok(ready)
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage(),
    errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base)
  await page.locator('.home-content-grid').waitFor()
  await page.getByRole('button', { name: 'Configurações', exact: true }).last().click()
  const settings = page.getByRole('dialog', { name: 'Configurações e dados' })
  await settings.getByRole('button', { name: 'IA · Modelos', exact: true }).click()
  const manager = page.getByRole('dialog', { name: 'IA · Modelos', exact: true })
  await manager.getByText('OFF · IA desligada', { exact: true }).waitFor()
  assert.equal(calls, 0)
  assert.equal(
    await manager.getByRole('button', { name: 'Verificar runtime', exact: true }).isDisabled(),
    true
  )
  await page.keyboard.press('Escape')
  await settings.getByLabel('Modo de IA', { exact: true }).selectOption('LOCAL_SERVER')
  await settings.getByRole('checkbox', { name: /Autorizo o envio ao servidor pr/ }).check()
  await settings.getByRole('button', { name: 'Salvar configuração de IA', exact: true }).click()
  await settings.getByRole('button', { name: 'IA · Modelos', exact: true }).click()
  await manager.getByText('LOCAL_SERVER', { exact: true }).waitFor()
  assert.equal(calls, 0)
  await manager.getByRole('button', { name: 'Verificar runtime', exact: true }).click()
  await manager.getByText('fixture:tiny', { exact: true }).waitFor()
  await manager.getByLabel('Identificador do modelo').fill('qwen3:0.6b')
  async function confirmDownload() {
    await manager.getByRole('button', { name: 'Baixar ou retomar modelo' }).click()
    const confirmation = page.getByRole('dialog', { name: 'Confirmar download', exact: true })
    const confirm = confirmation.getByRole('button', { name: 'Confirmar e baixar' })
    assert.equal(await confirm.isDisabled(), true)
    await confirmation.getByLabel('Conferi espaço livre', { exact: false }).check()
    assert.equal(await confirm.isDisabled(), true)
    await confirmation.getByLabel('Conferi origem e licença', { exact: false }).check()
    await confirm.click()
  }
  await confirmDownload()
  await manager.getByText('25% das camadas conhecidas', { exact: false }).waitFor()
  await manager.getByRole('button', { name: 'Cancelar download' }).click()
  await manager.getByRole('alert').filter({ hasText: 'cancelada' }).waitFor()
  assert.equal(pulls, 1)
  slow = false
  await confirmDownload()
  await manager.getByText('Download concluído pelo runtime.', { exact: false }).waitFor()
  assert.equal(pulls, 2)
  const row = manager
    .locator('.models-list li')
    .filter({ has: page.locator('strong', { hasText: 'qwen3:0.6b' }) })
    .filter({ has: page.getByRole('button', { name: 'Usar como padrão' }) })
  await row.getByRole('button', { name: 'Usar como padrão' }).click()
  await row.getByText('Padrão de conversa', { exact: false }).waitFor()
  mkdirSync('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/models-desktop.png', fullPage: true })
  await row.getByRole('button', { name: 'Excluir modelo qwen3:0.6b', exact: true }).click()
  const remove = page.getByRole('dialog', { name: 'Excluir modelo?', exact: true })
  assert.equal(await remove.getByRole('button', { name: 'Excluir do runtime' }).isDisabled(), true)
  await remove.getByLabel('Confirmo a exclusão', { exact: false }).check()
  await remove.getByRole('button', { name: 'Excluir do runtime' }).click()
  await manager.getByText('Modelo excluído do runtime.', { exact: true }).waitFor()
  assert.equal(installed.has('qwen3:0.6b'), false)
  assert.equal((await (await fetch(base + '/api/ai/settings')).json()).settings.model, '')
  failed = true
  await manager.getByRole('button', { name: 'Verificar runtime', exact: true }).click()
  await manager.getByRole('alert').waitFor()
  failed = false
  await page.keyboard.press('Escape')
  await settings.getByLabel('Modo de IA', { exact: true }).selectOption('OFF')
  await settings.getByRole('button', { name: 'Salvar configuração de IA', exact: true }).click()
  await settings.getByRole('button', { name: 'IA · Modelos', exact: true }).click()
  await manager.getByText('OFF · IA desligada', { exact: true }).waitFor()
  const before = calls
  await page.keyboard.press('Escape')
  assert.equal(await manager.count(), 0)
  assert.equal(await settings.isVisible(), true)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Configurações', exact: true }).last().click()
  await settings.getByRole('button', { name: 'IA · Modelos', exact: true }).click()
  await manager.getByText('OFF · IA desligada', { exact: true }).waitFor()
  assert.equal(calls, before)
  await manager.getByLabel('Identificador do modelo').fill('qwen3:0.6b')
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab')
    assert.equal(
      await manager.evaluate((element) => element.contains(document.activeElement)),
      true
    )
  }
  const bounds = await manager.boundingBox()
  assert.ok(bounds.width <= 390)
  assert.equal(
    await manager.evaluate((element) => element.scrollWidth <= element.clientWidth),
    true
  )
  await page.screenshot({ path: 'artifacts/models-mobile.png', fullPage: true })
  await page.keyboard.press('Escape')
  assert.equal(await settings.isVisible(), true)
  assert.deepEqual(errors, [])
  console.log(
    'Models browser OK: OFF/no calls, consent, detection, pull progress/cancel/retry, default, delete, errors, desktop/mobile and nested dialog focus.'
  )
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) {
    mkdirSync('artifacts', { recursive: true })
    await page.screenshot({ path: 'artifacts/models-failure.png', fullPage: true })
  }
  throw error
} finally {
  await browser?.close()
  fixture.closeAllConnections()
  await new Promise((resolve) => fixture.close(resolve))
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-model-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
