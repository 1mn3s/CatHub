import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer } from 'node:http'

const directory = mkdtempSync(join(tmpdir(), 'cat-models-v2-browser-'))
const repository = 'fixture/Tiny-Chat-GGUF', filename = 'Tiny-Q4_K_M.gguf'
const identifier = `hf.co/${repository}:${filename}`
const metadata = { id: repository, private: false, gated: false, sha: 'b'.repeat(40), pipeline_tag: 'text-generation',
  cardData: { license: 'apache-2.0' }, gguf: { architecture: 'llama', chat_template: '{{ messages }}' },
  siblings: [
    { rfilename: 'Tiny-Q8_0.gguf', size: 2 * 1024 ** 3, lfs: { sha256: 'd'.repeat(64) } },
    { rfilename: filename, size: 1024 ** 3, lfs: { sha256: 'a'.repeat(64) } }
  ] }
let hfCalls = 0, runtimeCalls = 0, pulls = 0, slow = false, failed = false
const installed = new Map()
const fixture = createServer(async (req, res) => {
  if (req.url.startsWith('/hf/')) {
    hfCalls++
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(req.url.startsWith('/hf/api/models?') ? [{ id: repository }] : metadata)); return
  }
  runtimeCalls++
  if (failed) { res.writeHead(500).end('PRIVATE FIXTURE FAILURE'); return }
  if (req.url === '/api/version') { res.end(JSON.stringify({ version: '0.30.0' })); return }
  if (req.url === '/api/ps') { res.end(JSON.stringify({ models: [] })); return }
  if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [...installed].map(([name, size]) => ({ name, size })) })); return }
  let body = ''; for await (const chunk of req) body += chunk
  const input = JSON.parse(body)
  if (req.url === '/api/pull') {
    assert.deepEqual(input, { model: identifier, stream: true })
    pulls++; res.setHeader('content-type', 'application/x-ndjson')
    res.write(JSON.stringify({ status: 'pulling layer', digest: 'sha256:' + 'a'.repeat(64), total: 1000, completed: 250 }) + '\n')
    if (slow) return
    installed.set(identifier, 1000); res.end(JSON.stringify({ status: 'success' }) + '\n'); return
  }
  if (req.url === '/api/delete') { installed.delete(input.model); res.end(); return }
  assert.fail('No inference or other runtime operations expected')
})
fixture.listen(0, '127.0.0.1'); await once(fixture, 'listening')
const endpoint = `http://127.0.0.1:${fixture.address().port}`
const reserved = createServer().listen(0, '127.0.0.1'); await once(reserved, 'listening')
const port = reserved.address().port; await new Promise((r) => reserved.close(r))
const base = `http://127.0.0.1:${port}`
// Test-only preload intercepts the fixed HF host. Production has no endpoint override.
const preload = join(directory, 'hf-fixture.mjs')
writeFileSync(preload, `const original = globalThis.fetch;
globalThis.fetch = (input, options) => {
 const url = new URL(String(input));
 if (url.origin === 'https://huggingface.co') return original(${JSON.stringify(endpoint + '/hf')} + url.pathname + url.search, options);
 if (url.hostname !== '127.0.0.1') throw Error('External request forbidden in browser fixture');
 return original(input, options);
};`, 'utf8')
const server = spawn(process.execPath, ['--import', pathToFileURL(preload).href, 'server/dist/index.js'], {
  windowsHide: true, env: { ...process.env, DATA_DIR: directory, CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '',
    HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base, CATSTUDY_AI_ENDPOINTS: endpoint, CATSTUDY_AI_TIMEOUT_MS: '4000' },
  stdio: ['ignore', 'pipe', 'pipe']
})
let browser, logs = ''
server.stdout.on('data', (v) => { logs += v }); server.stderr.on('data', (v) => { logs += v })
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(logs)
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(ready, logs)
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(10000)
  await page.goto(base)
  await page.getByRole('button', { name: 'Configurações', exact: true }).last().click()
  const settings = page.getByRole('dialog', { name: 'Configurações e dados', exact: true })
  await settings.getByRole('button', { name: 'Cat Chat · Modelos', exact: true }).click()
  const manager = page.getByRole('dialog', { name: 'Cat Chat · Modelos', exact: true })
  await manager.getByRole('button', { name: 'Hugging Face', exact: true }).click()
  await manager.getByText('Não verificado', { exact: true }).waitFor()
  assert.equal(await manager.locator('.models-status-pill.is-online').count(), 0)
  const search = manager.getByRole('button', { name: 'Pesquisar no Hugging Face', exact: true })
  await manager.getByLabel('Pesquisar Hugging Face', { exact: true }).fill('Tiny')
  assert.equal(await search.isDisabled(), true)
  assert.equal(hfCalls, 0); assert.equal(runtimeCalls, 0)
  await manager.getByLabel('Autorizo consultas de metadados públicos', { exact: false }).check()
  await search.click()
  await manager.getByRole('button', { name: `Detalhes de ${repository}`, exact: true }).click()
  assert.equal(await manager.getByRole('button', { name: 'Selecionar GGUF', exact: true }).isDisabled(), true)
  assert.equal(hfCalls, 2); assert.equal(runtimeCalls, 0); assert.equal(pulls, 0)
  assert.equal((await (await fetch(base + '/api/chat/settings')).json()).settings.mode, 'OFF')
  await page.keyboard.press('Escape')
  await settings.getByLabel('Modo do Cat Chat').selectOption('LOCAL_SERVER')
  await settings.getByRole('checkbox', { name: /Autorizo o Cat Chat a usar/ }).check()
  await settings.getByRole('button', { name: 'Salvar configuração do Cat Chat', exact: true }).click()
  await settings.getByText('LOCAL · sem padrão', { exact: true }).waitFor()
  await settings.getByRole('button', { name: 'Cat Chat · Modelos', exact: true }).click()
  await manager.getByText('LOCAL_SERVER', { exact: true }).waitFor()
  await manager.getByText('Não verificado', { exact: true }).waitFor()
  assert.equal(await manager.locator('.models-status-pill.is-online').count(), 0)
  assert.equal(await manager.getByRole('button', { name: 'Baixar ou retomar modelo', exact: true }).isDisabled(), true)
  assert.equal(hfCalls, 2); assert.equal(runtimeCalls, 0)
  let releaseProbe
  const gate = new Promise((resolve) => { releaseProbe = resolve })
  await page.route('**/api/chat/models/runtime', async (route) => { await gate; await route.continue() }, { times: 1 })
  await manager.getByRole('button', { name: 'Verificar runtime', exact: true }).click()
  await manager.getByText('Verificando', { exact: true }).waitFor()
  assert.equal(await manager.locator('.models-status-pill.is-online').count(), 0)
  releaseProbe()
  await manager.getByText(`Ollama 0.30.0 disponível em ${endpoint}.`, { exact: true }).waitFor()
  await manager.getByText('Conectado', { exact: true }).waitFor()
  assert.equal(await manager.locator('.models-status-pill.is-online').count(), 1)
  // Verify filters (task, size, compatibility) and rich cards on Ollama Library tab
  assert.equal(await manager.getByLabel('Filtro por tarefa').inputValue(), 'all')
  assert.equal(await manager.getByLabel('Filtro por tamanho').inputValue(), 'all')
  assert.equal(await manager.getByLabel('Filtro de compatibilidade').inputValue(), 'all')
  await manager.getByLabel('Filtro por tamanho').selectOption('small')
  await manager.locator('.model-card').filter({ hasText: 'qwen3:0.6b' }).waitFor()
  await manager.getByLabel('Filtro por tamanho').selectOption('all')
  mkdirSync('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/model-manager-v2-desktop-ollama.png', fullPage: true })
  await manager.getByRole('button', { name: 'Hugging Face', exact: true }).click()
  await manager.getByLabel('Autorizo consultas de metadados públicos', { exact: false }).check()
  await manager.getByLabel('RAM do runtime', { exact: true }).fill('8')
  await manager.getByLabel('VRAM do runtime').fill('4')
  await manager.getByLabel('Disco livre no runtime').fill('8')
  await manager.getByLabel('Pesquisar Hugging Face', { exact: true }).fill('Tiny')
  await manager.getByRole('button', { name: 'Pesquisar no Hugging Face', exact: true }).click()
  await manager.getByRole('button', { name: `Detalhes de ${repository}`, exact: true }).waitFor()
  await manager.getByLabel('Filtro por tamanho').selectOption('small')
  await manager.getByLabel('Filtro por tarefa').selectOption('code')
  assert.equal(await manager.getByRole('button', { name: `Detalhes de ${repository}`, exact: true }).count(), 0)
  await manager.getByLabel('Filtro por tamanho').selectOption('all')
  await manager.getByLabel('Filtro por tarefa').selectOption('all')
  await manager.getByRole('button', { name: `Detalhes de ${repository}`, exact: true }).click()
  await manager.getByLabel('Arquivo GGUF', { exact: true }).selectOption(filename)
  await manager.getByRole('button', { name: 'Atualizar estimativa e metadados', exact: true }).click()
  assert.equal(await manager.getByLabel('Arquivo GGUF', { exact: true }).inputValue(), filename)
  await manager.getByText('Provavelmente adequado.', { exact: false }).waitFor()
  await page.screenshot({ path: 'artifacts/model-manager-v2-desktop-hf.png', fullPage: true })
  assert.equal(pulls, 0)
  await manager.getByRole('button', { name: 'Selecionar GGUF', exact: true }).click()
  async function confirmDownload() {
    const confirmation = page.getByRole('dialog', { name: 'Confirmar download', exact: true })
    assert.equal(await confirmation.getByRole('button', { name: 'Confirmar e baixar', exact: true }).isDisabled(), true)
    await confirmation.getByLabel('Conferi espaço livre', { exact: false }).check()
    await confirmation.getByLabel('Conferi origem e licença', { exact: false }).check()
    await confirmation.getByRole('button', { name: 'Confirmar e baixar', exact: true }).click()
  }
  await confirmDownload()
  await manager.getByText('Download concluído pelo runtime.', { exact: false }).waitFor()
  await manager.locator('.models-list strong').getByText(identifier, { exact: true }).waitFor()
  assert.equal(pulls, 1)
  const study = await (await fetch(base + '/api/ai/settings')).json()
  assert.equal(study.settings.mode, 'OFF')
  assert.equal((await (await fetch(base + '/api/chat/settings')).json()).settings.model, '')
  await manager.getByRole('button', { name: 'Usar como padrão', exact: true }).click()
  await manager.getByText('Modelo padrão salvo.', { exact: false }).waitFor()
  assert.equal((await (await fetch(base + '/api/chat/settings')).json()).settings.model, identifier)
  await manager.getByRole('button', { name: `Excluir modelo ${identifier}`, exact: true }).click()
  const removal = page.getByRole('dialog', { name: 'Excluir modelo?', exact: true })
  await removal.getByLabel('Confirmo a exclusão', { exact: false }).check()
  await removal.getByRole('button', { name: 'Excluir do runtime', exact: true }).click()
  await manager.getByText('Modelo excluído do runtime.', { exact: true }).waitFor()
  assert.equal(installed.size, 0)
  slow = true
  await manager.getByRole('button', { name: 'Selecionar GGUF', exact: true }).click()
  await confirmDownload()
  await manager.getByRole('button', { name: 'Cancelar download', exact: true }).click()
  await manager.getByRole('alert').waitFor()
  failed = true
  await manager.getByRole('button', { name: 'Verificar runtime', exact: true }).click()
  await manager.getByRole('alert').waitFor()
  await manager.getByText('Indisponível', { exact: true }).waitFor()
  assert.equal(await manager.locator('.models-status-pill.is-online').count(), 0)
  await manager.getByRole('alert').filter({ hasText: '/api/version' }).waitFor()
  assert.equal(await manager.getByRole('button', { name: 'Selecionar GGUF', exact: true }).isDisabled(), true)
  failed = false
  await manager.getByRole('button', { name: 'Verificar runtime', exact: true }).click()
  await manager.getByText('Conectado', { exact: true }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await manager.evaluate((e) => e.scrollWidth <= e.clientWidth), true)
  mkdirSync('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/model-manager-v2-mobile.png', fullPage: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value }, theme)
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 })
      assert.equal(await manager.evaluate((e) => e.scrollWidth <= e.clientWidth), true)
      await page.screenshot({ path: `artifacts/model-manager-v2-${theme}-${width}.png`, fullPage: true })
    }
  }
  assert.deepEqual(errors, [])
  console.log('Model Manager V2 browser OK: OFF/no network, Chat grant/Study OFF, HF search/details/manual hardware, explicit exact-file pull, installed/default/delete/cancel, runtime failure and mobile.')
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) {
    console.log('V2 fixture diagnostics', { hfCalls, runtimeCalls, pulls, text: await page.locator('.models-modal').allTextContents() })
    mkdirSync('artifacts', { recursive: true })
    await page.screenshot({ path: 'artifacts/model-manager-v2-failure.png', fullPage: true })
  }
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) { const ended = once(server, 'exit'); server.kill(); await ended }
  fixture.closeAllConnections(); await new Promise((r) => fixture.close(r))
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-models-v2-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
