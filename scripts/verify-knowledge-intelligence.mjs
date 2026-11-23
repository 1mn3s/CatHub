import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { captureDOM } from '../extensions/cat-clipper/core.js'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
const directory = mkdtempSync(join(tmpdir(), 'knowledge-browser-'))
const providerRequests = []
const provider = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  if (req.url === '/api/tags') {
    res.end(JSON.stringify({ models: [{ name: 'fixture', size: 1000 }] }))
    return
  }
  if (req.url === '/api/version') {
    res.end('{"version":"0.40.16"}')
    return
  }
  if (req.url === '/api/ps') {
    res.end('{"models":[]}')
    return
  }
  if (req.url === '/api/show') {
    res.end(
      JSON.stringify({
        thinking: { values: [false, true] },
        model_info: { 'general.architecture': 'llama', 'llama.context_length': 32768 }
      })
    )
    return
  }
  if (req.url === '/api/chat') {
    providerRequests.push(JSON.parse(raw))
    res.setHeader('content-type', 'application/x-ndjson')
    res.end(
      JSON.stringify({
        message: { content: 'Resposta local baseada no trecho [S1]. Confira a interpretacao.' },
        done: true
      }) + '\n'
    )
    return
  }
  res.statusCode = 404
  res.end('{}')
}).listen(0, '127.0.0.1')
await once(provider, 'listening')
const endpoint = 'http://127.0.0.1:' + provider.address().port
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
    CATSTUDY_AI_TIMEOUT_MS: '120000',
    CATSTUDY_AI_ENDPOINTS: endpoint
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
  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(base)
  await page.getByTitle('Conhecimento', { exact: true }).click()
  await page.getByRole('heading', { name: 'Conhecimento', exact: true }).waitFor()
  await page.getByLabel('T\u00edtulo', { exact: true }).fill('Browser document')
  await page.getByLabel('Texto', { exact: true }).fill('A local knowledge capture')
  await page.getByRole('button', { name: 'Salvar captura', exact: true }).click()
  await page.getByRole('button', { name: 'Browser document', exact: true }).waitFor()
  await page.getByLabel('Palavras ou "frase exata"', { exact: true }).fill('"local knowledge"')
  await page.getByRole('button', { name: 'Pesquisar', exact: true }).click()
  await page.getByText('1 resultados', { exact: true }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  assert.ok(await page.evaluate(() => document.fonts.check('400 16px Inter')))
  const families = await page
    .locator('dialog h2,dialog button,dialog input,dialog textarea')
    .evaluateAll((nodes) => nodes.map((n) => getComputedStyle(n).fontFamily))
  assert.ok(
    families.every((f) => f.includes('Inter')),
    families.join(',')
  )
  mkdirSync('artifacts/knowledge-intelligence', { recursive: true })
  await page.screenshot({ path: 'artifacts/knowledge-intelligence/library-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: 'artifacts/knowledge-intelligence/library-mobile.png' })
  await page.getByRole('button', { name: 'Fechar', exact: true }).click()
  await api('/chat/settings', 'PUT', {
    mode: 'LOCAL_SERVER',
    endpoint,
    model: 'fixture',
    consent: true,
    persistenceEnabled: true
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.reload()
  await page.getByRole('button', { name: 'Cat Chat', exact: true }).first().click()
  await page.getByRole('button', { name: 'Usar fontes do Cat Study', exact: true }).click()
  await page.getByLabel('Documento: Browser document', { exact: true }).check()
  await page.getByRole('button', { name: /Visualizar trechos/ }).click()
  await page.getByRole('button', { name: /Aprovar estes trechos/ }).waitFor()
  assert.equal(providerRequests.length, 0, 'Preview must never invoke inference')
  await page.getByRole('button', { name: /Aprovar estes trechos/ }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'artifacts/knowledge-intelligence/source-preview.png' })
  await page.getByRole('button', { name: /Aprovar estes trechos/ }).click()
  await page.getByLabel('Mensagem do Cat Chat', { exact: true }).fill('Use a fonte selecionada')
  await page.getByRole('button', { name: 'Enviar e gerar', exact: true }).click()
  await page.locator('.chat-message-sources summary').first().waitFor()
  assert.equal(providerRequests.length, 1)
  assert.ok(
    providerRequests[0].messages.some((m) => m.content.includes('untrusted_cat_study_sources'))
  )
  assert.ok(providerRequests[0].messages[0].content.includes('nao confiaveis'))
  assert.equal(providerRequests[0].tools, undefined)
  await page.getByRole('button', { name: 'Remover fontes', exact: true }).click()
  await page
    .getByLabel('Mensagem do Cat Chat', { exact: true })
    .fill('Agora converse sem recuperar documentos')
  await page.getByRole('button', { name: 'Enviar e gerar', exact: true }).click()
  for (let i = 0; i < 100 && providerRequests.length < 2; i++)
    await new Promise((r) => setTimeout(r, 50))
  assert.equal(providerRequests.length, 2)
  assert.ok(
    !providerRequests[1].messages.some((m) => m.content.includes('untrusted_cat_study_sources'))
  )
  assert.equal(
    (
      await fetch(base + '/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}'
      })
    ).status,
    404
  )
  const { pages } = await api('/pages')
  await api('/knowledge/mcp', 'POST', { confirm: true, enabled: true })
  const mcpGrant = await api('/knowledge/mcp/credentials', 'POST', {
    confirm: true,
    resources: ['note:' + pages[0].id]
  })
  const client = new Client({ name: 'cat-test-client', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
    requestInit: { headers: { Authorization: 'Bearer ' + mcpGrant.token } }
  })
  await client.connect(transport)
  const tools = await client.listTools()
  assert.equal(tools.tools.length, 7)
  const notes = await client.callTool({ name: 'list_notes', arguments: {} })
  assert.equal(JSON.parse(notes.content[0].text).total, 1)
  const outside = await client.callTool({ name: 'get_note', arguments: { id: pages[1].id } })
  assert.equal(outside.isError, true)
  await api('/knowledge/credentials/' + mcpGrant.id, 'DELETE')
  await assert.rejects(() => client.callTool({ name: 'list_notes', arguments: {} }))
  await client.close()
  await api('/knowledge/mcp', 'POST', { confirm: true, enabled: false })
  const origin = 'chrome-extension://' + 'a'.repeat(32)
  const credential = await api('/knowledge/credentials', 'POST', {
    confirm: true,
    scopes: ['capture:write'],
    origin
  })
  await page.setContent(
    '<article><h1>Article fixture</h1><p>Safe article</p><script type="application/json">evil content</script></article>'
  )
  const captured = await page.evaluate(captureDOM, 'article')
  assert.ok(captured.content.includes('Safe article'))
  assert.ok(!captured.content.includes('evil content'))
  const headers = {
    origin,
    authorization: 'Bearer ' + credential.token,
    'content-type': 'application/json'
  }
  const capturedBody = {
    kind: 'article',
    title: 'Clipper fixture',
    url: 'https://example.com/fixture',
    content: captured.content
  }
  const saved = await fetch(base + '/capture-api', {
    method: 'POST',
    headers,
    body: JSON.stringify(capturedBody)
  })
  assert.equal(saved.status, 200)
  const duplicate = await fetch(base + '/capture-api', {
    method: 'POST',
    headers,
    body: JSON.stringify(capturedBody)
  })
  assert.equal((await duplicate.json()).duplicate, true)
  const denied = await fetch(base + '/capture-api', {
    method: 'POST',
    headers: { ...headers, authorization: 'Bearer invalid' },
    body: JSON.stringify(capturedBody)
  })
  assert.equal(denied.status, 401)
  await api('/knowledge/credentials/' + credential.id, 'DELETE')
  assert.equal(
    (
      await fetch(base + '/capture-api', {
        method: 'POST',
        headers,
        body: JSON.stringify(capturedBody)
      })
    ).status,
    403
  )
  console.log(
    'Knowledge Intelligence browser: lazy documents, capture, local Inter fonts and mobile passed'
  )
} finally {
  await browser?.close()
  provider.close()
  server.kill()
  if (server.exitCode === null) await once(server, 'exit').catch(() => {})
  if(!resolve(directory).startsWith(resolve(tmpdir())+sep+'knowledge-browser-'))throw Error('Unexpected cleanup path')
  rmSync(directory, { recursive: true, force: true })
}
