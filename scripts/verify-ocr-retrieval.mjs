import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer as httpServer } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

function fixturePdf(pages, blank = false) {
  const objects = ['', '<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  const kids = []
  for (let page = 1; page <= pages; page++) {
    const id = objects.length
    kids.push(`${id} 0 R`)
    const text = blank ? '' : page === pages ? 'Mateus 27:35 E havendo-o crucificado repartiram suas vestes.' : `Historia introdutoria, pagina ${page}.`
    const stream = `BT /F1 12 Tf 20 700 Td (${text}) Tj ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`)
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  }
  objects[2] = `<< /Type /Pages /Count ${pages} /Kids [${kids.join(' ')}] >>`
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (let i = 1; i < objects.length; i++) { offsets.push(Buffer.byteLength(pdf)); pdf += `${i} 0 obj\n${objects[i]}\nendobj\n` }
  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n` + offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  return Buffer.from(pdf + `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
}

const directory = mkdtempSync(join(tmpdir(), 'cathub-ocr-browser-'))
let captured = ''
const upstream = httpServer(async (req, res) => {
  res.setHeader('content-type', 'application/json')
  if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'qwen3:8b', size: 1 }] })); return }
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  captured = Buffer.concat(chunks).toString()
  res.setHeader('content-type', 'application/x-ndjson')
  res.end(JSON.stringify({ message: { content: 'Localizei Mateus 27:35 na página 251.' }, done: true }) + '\n')
})
upstream.listen(0, '127.0.0.1')
await once(upstream, 'listening')
const endpoint = `http://127.0.0.1:${upstream.address().port}`
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'),
    CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', HOST: '127.0.0.1',
    PORT: String(port), PUBLIC_ORIGIN: base, CATSTUDY_AI_ENDPOINTS: endpoint },
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '', browser
server.stdout.on('data', chunk => { logs += chunk })
server.stderr.on('data', chunk => { logs += chunk })
const request = async (path, method = 'GET', body) => {
  const response = await fetch(base + '/api' + path, { method,
    headers: { origin: base, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  assert.ok(response.ok, await response.clone().text())
  return response.json()
}
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(logs)
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.ok(ready, logs)
  const { page: note } = await request('/pages', 'POST', { title: 'Biblia.pdf' })
  await request('/ai/settings', 'PUT', { mode: 'LOCAL_SERVER', endpoint, model: 'qwen3:8b', consent: true, historyEnabled: false })
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/#/library/' + note.id)
  await page.locator('.tiptap-body').waitFor()
  await page.getByRole('button', { name: 'OCR e PDFs', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'OCR & PDF', exact: true })
  await dialog.locator('input[type="file"]').setInputFiles({ name: 'Biblia.pdf', mimeType: 'application/pdf', buffer: fixturePdf(251) })
  await dialog.getByRole('button', { name: 'Extrair PDF inteiro', exact: true }).click()
  let documents = []
  for (let i = 0; i < 150; i++) {
    documents = (await request('/knowledge/documents')).documents
    if (documents.some(document => document.charCount > 5000)) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.ok(documents.length, await dialog.innerText())
  const indexed = await request('/knowledge/documents/' + documents[0].id)
  assert.match(indexed.document.extractedText, /Página 251/)
  assert.match(indexed.document.extractedText, /crucificado/)
  await dialog.locator('input[type="file"]').setInputFiles({ name: 'Outro-livro-escaneado.pdf', mimeType: 'application/pdf', buffer: fixturePdf(1, true) })
  await dialog.getByText('PDF (1 pág.) · página escaneada.', { exact: true }).waitFor()
  assert.equal(await dialog.getByLabel('Texto extraído', { exact: true }).inputValue(), '', 'Changing the source must clear the previous book text')
  await dialog.getByRole('button', { name: 'Fechar estúdio OCR', exact: true }).click()
  await page.goto(base + '/#/chat')
  await page.getByRole('button', { name: 'Fontes da Biblioteca', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Biblia.pdf/ }).click()
  await page.getByRole('button', { name: 'Concluir', exact: true }).click()
  const message = page.getByLabel('Mensagem para o Chat de IA')
  await message.fill('analise todas as partes dessa biblia sobre a cuxificação')
  await message.press('Enter')
  const report = page.getByRole('link', { name: /Ver ocorrências/ }).first()
  await report.waitFor()
  assert.match(captured, /crucificado/)
  assert.match(captured, /Página 251/)
  const reportResponse = await fetch(new URL(await report.getAttribute('href'), base))
  assert.equal(reportResponse.status, 200)
  assert.match(await reportResponse.text(), /Página 251/)
  assert.deepEqual(errors, [])
  console.log('OCR retrieval OK: all 251 PDF pages extracted, automatically indexed, attached to a note, retrieved by topic and sent with page citations to the local provider; occurrence report opens from chat; switching books clears stale text.')
} finally {
  await browser?.close()
  if (server.exitCode === null) { server.kill(); await once(server, 'exit') }
  upstream.closeAllConnections()
  await new Promise(resolve => upstream.close(resolve))
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-ocr-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
