import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const directory = mkdtempSync(join(tmpdir(), 'knowledge-browser-'))
const reserved = createServer().listen(0, '127.0.0.1')
await once(reserved, 'listening')
const port = reserved.address().port
await new Promise((r) => reserved.close(r))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    DATA_DIR: directory,
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_ORIGIN: base,
    CATSTUDY_MODE: 'PERSONAL_LOCAL',
    CATSTUDY_LOCAL_OWNER_ID: '',
    CATSTUDY_AI_TIMEOUT_MS: '120000'
  }
})
let browser,
  logs = ''
server.stdout.on('data', (v) => {
  logs += v
})
server.stderr.on('data', (v) => {
  logs += v
})
async function api(path, method = 'GET', body) {
  const response = await fetch(base + '/api' + path, {
    method,
    headers: { origin: base, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  assert.ok(response.ok, `${path}: ${response.status}`)
  return response.json()
}
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base + '/api/health')).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const { page: note } = await api('/pages', 'POST', { title: 'Recovery browser fixture' })
  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(base)
  await page.getByText('Recovery browser fixture', { exact: true }).first().click()
  const history = page.getByRole('button', { name: 'Histórico da página' })
  const toggle=page.getByTitle(/Detalhes da p.gina/,{exact:true})
  await toggle.waitFor()
  if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click()
  await history.click()
  await page.getByRole('button', { name: 'Criar revisão manual' }).click()
  await page.getByRole('button', {name:/Manual.*Recovery browser fixture/}).click()
  await page.getByRole('heading',{name:/Atual: Recovery browser fixture/}).waitFor()
  await page.screenshot({path:join(directory,'history-desktop.png')})
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:/Restaurar revis.o/,exact:true}).click()
  await page.getByRole('button',{name:/Criar revis.o manual/}).waitFor()
  await page.getByRole('button', { name: 'Fechar', exact: true }).click()
  await api(`/pages/${note.id}`, 'DELETE')
  await page.reload()
  await page.getByTitle('Lixeira', { exact: true }).click()
  await page.getByRole('button', { name: 'Restaurar', exact: true }).click()
  await page.getByText('Lixeira vazia.').waitFor()
  await page.getByRole('button', { name: 'Fechar', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok((await api(`/pages/${note.id}`)).page)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    'Knowledge Core browser: history, manual revision, trash restore and mobile layout passed'
  )
} finally {
  await browser?.close()
  server.kill()
  await once(server, 'exit').catch(() => {})
  rmSync(directory, { recursive: true, force: true })
}
