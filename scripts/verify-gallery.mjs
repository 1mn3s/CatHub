import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import { unzipSync } from 'fflate'

const directory = mkdtempSync(join(tmpdir(), 'cathub-gallery-browser-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'), CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: ' ', HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base },
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '', browser, page
server.stdout.on('data', chunk => { logs += chunk })
server.stderr.on('data', chunk => { logs += chunk })
const request = async (path, method = 'GET', body) => {
  const form = body instanceof FormData
  const response = await fetch(base + '/api' + path, { method, headers: { origin: base, ...(form ? {} : { 'content-type': 'application/json' }) }, body: body && (form ? body : JSON.stringify(body)) })
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${await response.clone().text()}`)
  return response.json()
}
const screenshot = async name => {
  mkdirSync('artifacts/gallery', { recursive: true })
  await page.screenshot({ path: `artifacts/gallery/${name}.png`, fullPage: true, animations: 'disabled' })
}
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw Error(logs)
    try { if ((await fetch(base + '/api/health')).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  const folder = (await request('/pages', 'POST', { title: 'Biologia' })).page
  const form = new FormData()
  form.append('file', new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1kAAAAASUVORK5CYII=', 'base64')], 'celula.png', { type: 'image/png' }))
  const image = await request('/uploads', 'POST', form)
  const assetForm = new FormData()
  assetForm.append('file', new File(['Revisar organelas.'], 'resumo.txt'))
  const asset = await request('/workspace/assets', 'POST', assetForm)
  const note = (await request('/pages', 'POST', { title: 'Citologia', parentId: folder.id, content: { type: 'doc', content: [
    { type: 'image', attrs: { src: image.url } },
    { type: 'paragraph', content: [{ type: 'text', text: 'Resumo', marks: [{ type: 'link', attrs: { href: `/api/workspace/assets/${asset.id}` } }] }] }
  ] } })).page
  browser = await chromium.launch()
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/#/gallery')
  await page.getByRole('heading', { name: 'Galeria', exact: true }).waitFor()
  await page.getByText('celula.png', { exact: true }).waitFor()
  assert.equal(await page.locator('.gallery-card').count(), 2)
  await screenshot('desktop')
  await page.getByLabel('Buscar na galeria').fill('resumo')
  assert.equal(await page.locator('.gallery-card').count(), 1)
  await page.getByLabel('Buscar na galeria').fill('')
  await page.getByLabel('Tipo de arquivo').selectOption('image')
  assert.equal(await page.locator('.gallery-card').count(), 1)
  await page.getByRole('button', { name: 'Visualizar celula.png' }).click()
  await page.getByRole('dialog').waitFor()
  await page.getByRole('button', { name: 'Fechar prévia' }).click()
  await page.getByLabel('Tipo de arquivo').selectOption('all')
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Baixar galeria em pastas' }).click()
  const downloaded = await downloadEvent
  const files = unzipSync(readFileSync(await downloaded.path()))
  assert.equal(Object.keys(files).length, 2)
  assert.ok(Object.keys(files).every(path => path.startsWith('Galeria/Biologia/Citologia/')))
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await screenshot('mobile')
  await page.locator('.gallery-origins button').first().click()
  await page.waitForURL(`**/#/library/${note.id}`)
  await page.goto(base + '/#/studies')
  await page.getByRole('heading', { name: 'Estudos é um módulo opcional' }).waitFor()
  await request('/plugins/studies/install', 'POST', {})
  await page.reload()
  await page.getByRole('region', { name: 'Modo de Estudos' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Gallery OK: thumbnails, search, filters, modal preview, ZIP folder structure, source note navigation, mobile layout and optional studies installation.')
} catch (error) {
  if (page) await screenshot('failure')
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-gallery-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
