import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const directory = mkdtempSync(join(tmpdir(), 'cathub-video-browser-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'),
    CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', HOST: '127.0.0.1',
    PORT: String(port), PUBLIC_ORIGIN: base }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '', browser
server.stdout.on('data', chunk => { logs += chunk })
server.stderr.on('data', chunk => { logs += chunk })
const request = async (path, method = 'GET', body) => {
  const response = await fetch(base + '/api' + path, { method,
    headers: { origin: base, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${response.ok ? '' : await response.text()}`)
  return response.json()
}
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(logs)
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.ok(ready, logs)
  await request('/plugins/catvideo/install', 'POST', {})
  await request('/plugins/catvideo', 'PATCH', { enabled: true })
  const { page: note } = await request('/pages', 'POST', { title: 'Teste de download' })
  // Exercise the real HTTP job contract and validation failure without internet access.
  const started = await request('/plugin-runtime/video/downloads', 'POST', { url: '' })
  let invalid = started.download
  for (let i = 0; i < 20 && invalid.state === 'running'; i++) {
    await new Promise(resolve => setTimeout(resolve, 50))
    invalid = (await request(`/plugin-runtime/video/downloads/${invalid.id}`)).download
  }
  assert.equal(invalid.state, 'failed')
  assert.match(invalid.error, /URL/)

  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(15_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  let nextJob = 0, current
  const progress = (stage = 'preparing', totalBytes = null) => ({
    stage, downloadedBytes: 512, totalBytes, speedBytesPerSecond: 256, etaSeconds: 2
  })
  const job = () => ({ id: `job-${nextJob}`, state: 'running', progress: progress(), updatedAt: new Date().toISOString() })
  await page.route('**/api/plugin-runtime/video/downloads', async route => {
    nextJob++
    current = job()
    await route.fulfill({ status: 202, json: { download: current } })
  })
  await page.route('**/api/plugin-runtime/video/downloads/*', route => route.fulfill({ json: { download: current } }))
  await page.route('**/api/plugin-runtime/video/capabilities', route => route.fulfill({
    json: { ytDlp: { available: true, version: 'fixture' }, ffmpeg: { available: true }, installHint: '' }
  }))

  // Note insertion dialog: preparation, determinate progress, processing, failure.
  await page.goto(base + '/#/library/' + note.id)
  await page.locator('.tiptap-body').waitFor()
  await page.getByRole('button', { name: 'Mais ferramentas', exact: true }).click()
  await page.getByRole('button', { name: 'Inserir ou baixar vídeo (CatVideo)', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Link do vídeo', { exact: true }).fill('https://example.org/clip.mp4')
  await dialog.getByRole('button', { name: 'Baixar e inserir no texto', exact: true }).click()
  await dialog.getByText('Preparando download e consultando o site…', { exact: true }).waitFor()
  current = { ...current, progress: progress('downloading', 1024) }
  await dialog.getByText(/50\.0%/).waitFor()
  assert.equal(await dialog.getByRole('progressbar').getAttribute('value'), '50')
  current = { ...current, progress: progress('processing') }
  await dialog.getByText('Processando e unindo áudio e vídeo…', { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('progressbar').getAttribute('value'), null)
  current = { ...current, state: 'failed', error: 'Origem indisponível no teste' }
  await dialog.getByRole('alert').filter({ hasText: 'Origem indisponível' }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Baixar e inserir no texto', exact: true }).isEnabled(), true)
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click()

  // Sandbox plugin: unknown total, stale source, saving and successful completion.
  await page.goto(base + '/#/plugins/catvideo')
  const frame = page.frameLocator('iframe[title="CatVideo"]')
  await frame.locator('textarea').fill('https://example.org/clip.mp4')
  await frame.locator('button[type="submit"]').click()
  await frame.getByText('Preparando download e consultando o site…', { exact: true }).waitFor()
  current = { ...current, progress: progress('downloading'), updatedAt: new Date(Date.now() - 30_000).toISOString() }
  await frame.getByText(/tamanho total indisponível/).waitFor()
  await frame.getByText(/Sem novos dados há mais de 20 s/).waitFor()
  assert.equal(await frame.getByRole('progressbar').getAttribute('value'), null)
  current = { ...current, progress: progress('saving'), updatedAt: new Date().toISOString() }
  await frame.getByText('Salvando vídeo na biblioteca…', { exact: true }).waitFor()
  current = { ...current, state: 'completed', video: {
    id: 'fixture-video', title: 'Vídeo concluído', fileName: 'clip.mp4', mimeType: 'video/mp4',
    size: 1024, src: '/api/workspace/assets/fixture-video?inline=1', sourceUrl: null,
    duration: 900, uploader: null, createdAt: new Date().toISOString()
  } }
  await frame.getByText('Vídeo concluído', { exact: true }).waitFor()
  assert.equal(await frame.getByRole('progressbar').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Video UI OK: real job API, note dialog and sandbox progress, unknown total, stale source, processing, saving, failure and completion.')
} finally {
  await browser?.close()
  if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-video-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
