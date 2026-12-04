import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const directory = mkdtempSync(join(tmpdir(), 'cathub-large-text-browser-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'),
    CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', HOST: '127.0.0.1',
    PORT: String(port), PUBLIC_ORIGIN: base },
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '', browser
server.stdout.on('data', chunk => { logs += chunk })
server.stderr.on('data', chunk => { logs += chunk })
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(logs)
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.ok(ready, logs)
  const created = await fetch(base + '/api/pages', {
    method: 'POST', headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Livro integral OCR' })
  })
  assert.equal(created.status, 201)
  const { page: note } = await created.json()
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage()
  page.setDefaultTimeout(60000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/#/library/' + note.id)
  const text = 'Texto integral de um livro digitalizado por OCR. '.repeat(100000) + 'FIMDOOCRCOMPLETO'
  await page.locator('.tiptap-body').fill(text)
  await page.keyboard.press('Control+s')
  await assert.doesNotReject(async () => {
    const deadline = Date.now() + 60000
    while (Date.now() < deadline) {
      const saved = await fetch(base + '/api/pages/' + note.id).then(response => response.json())
      if (saved.page.plainText === text) return
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    throw new Error('The complete book was not saved')
  })
  await page.reload()
  await page.locator('.tiptap-body').waitFor()
  assert.equal(await page.locator('.tiptap-body').textContent(), text)
  assert.deepEqual(errors, [])
  console.log(`Complete OCR text OK: ${text.length.toLocaleString('en-US')} characters pasted, saved and reopened without truncation.`)
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    server.kill()
    await once(server, 'exit')
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-large-text-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
