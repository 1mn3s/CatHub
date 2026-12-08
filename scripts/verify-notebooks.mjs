import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createServer as netServer } from 'node:net'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

function pdfFixture() {
  const stream = 'BT /F1 12 Tf 20 700 Td (Gatos sao animais domesticos. EVIDENCIA_PDF_FINAL) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
  ]
  let pdf = '%PDF-1.4\n', offsets = []
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${object}\nendobj\n` })
  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`
  return Buffer.from(pdf + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
}

const directory = mkdtempSync(join(tmpdir(), 'cathub-notebook-browser-'))
let captured = '', server, browser, logs = ''
const generationRequests = []
const upstream = createServer(async (req, res) => {
  if (req.url === '/api/tags') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ models: [{ name: 'qwen3:8b', size: 1 }] })); return }
  const parts = []
  for await (const chunk of req) parts.push(chunk)
  const body = Buffer.concat(parts).toString()
  if (req.url === '/api/embed') {
    const input = JSON.parse(body).input
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ embeddings: input.map(text => /gato|felino/i.test(text) ? [1, 0, 0] : [0, 1, 0]) })); return
  }
  captured = body
  generationRequests.push(body)
  const payload = JSON.parse(body)
  const system = payload.messages.filter(message => message.role === 'system').map(message => message.content).join(' ')
  const context = payload.messages.find(message => message.role === 'user' && message.content.startsWith('{"type":"untrusted_study_sources"'))
  const refs = context ? JSON.parse(context.content).sources.flatMap(source => source.references || []) : []
  const marker = refs[0] ? `[[${refs[0].id}]]` : ''
  let answer = `Encontrei evidências de gatos nas fontes do caderno. ${marker}`
  if (system.includes('formato Q:')) answer = `Q: O que são gatos?\nA: Animais domésticos. ${marker}`
  else if (system.includes('tabela Markdown')) answer = `| Aspecto | Fonte A | Fonte B |\n| --- | --- | --- |\n| Concordância | Animais ${marker} | Domésticos ${refs[1] ? `[[${refs[1].id}]]` : marker} |`
  res.setHeader('content-type', 'application/x-ndjson')
  res.end(JSON.stringify({ message: { content: answer }, done: true }) + '\n')
})
upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening')
const endpoint = `http://127.0.0.1:${upstream.address().port}`
const socket = netServer().listen(0, '127.0.0.1'); await once(socket, 'listening')
const port = socket.address().port; await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
async function start() {
  server = spawn(process.execPath, ['server/dist/index.js'], { windowsHide: true,
    env: { ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'), CATSTUDY_MODE: 'PERSONAL_LOCAL',
      CATSTUDY_LOCAL_OWNER_ID: '', HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base, CATSTUDY_AI_ENDPOINTS: endpoint },
    stdio: ['ignore', 'pipe', 'pipe'] })
  server.stdout.on('data', chunk => { logs += chunk }); server.stderr.on('data', chunk => { logs += chunk })
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(logs)
    try { if ((await fetch(base + '/api/health')).ok) return } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('Servidor não iniciou: ' + logs)
}
async function stop() {
  if (!server || server.exitCode !== null) return
  const exited = once(server, 'exit'); server.kill(); await exited
}
async function request(path, method = 'GET', body) {
  const response = await fetch(base + '/api' + path, { method, headers: { origin: base, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  assert.ok(response.ok, await response.clone().text())
  return response.json()
}
async function waitFor(test, message) {
  for (let i = 0; i < 150; i++) { if (await test()) return; await new Promise(resolve => setTimeout(resolve, 150)) }
  throw new Error(message)
}
try {
  await start()
  await request('/ai/settings', 'PUT', { mode: 'LOCAL_SERVER', endpoint, model: 'qwen3:8b', consent: true, historyEnabled: false })
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/#/chat')
  await page.getByRole('button', { name: 'Abrir cadernos', exact: true }).click()
  const panel = page.getByRole('region', { name: 'Cadernos de análise' })
  await panel.getByLabel('Novo caderno', { exact: true }).fill('Pesquisa de animais')
  await panel.getByRole('button', { name: 'Criar caderno', exact: true }).click()
  await panel.getByRole('button', { name: 'Adicionar fontes', exact: true }).waitFor()
  const { notebooks } = await request('/notebooks'), id = notebooks[0].id
  await panel.getByRole('button', { name: 'Adicionar fontes', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('PDFs e arquivos de texto', { exact: true }).setInputFiles([
    { name: 'Animais.pdf', mimeType: 'application/pdf', buffer: pdfFixture() },
    { name: 'Notas.txt', mimeType: 'text/plain', buffer: Buffer.from('Introdução. '.repeat(7000) + '\nGatos EVIDENCIA_TEXTO_FINAL') }
  ])
  await waitFor(async () => { const { notebook } = await request(`/notebooks/${id}`); return notebook.sources.length === 2 && notebook.sources.every(s => s.status === 'ready') }, 'PDF/text sources did not finish indexing')
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click()
  const textSource = (await request(`/notebooks/${id}`)).notebook.sources.find(s => s.title === 'Notas.txt')
  assert.ok(textSource.charCount > 24000)
  await panel.getByText('Busca semântica local (opcional)', { exact: true }).click()
  await panel.getByLabel('Servidor Ollama', { exact: true }).fill(endpoint)
  await panel.getByLabel('Modelo de embeddings', { exact: true }).fill('test-embed')
  await panel.getByRole('button', { name: 'Salvar busca semântica', exact: true }).click()
  await waitFor(async () => (await request(`/notebooks/${id}`)).notebook.sources.every(s => s.semanticStatus === 'ready'), 'Embeddings did not complete')
  const sourceRow = panel.locator('.notebook-source').filter({ hasText: 'Animais.pdf' })
  await sourceRow.getByRole('checkbox').uncheck()
  await waitFor(async () => (await request(`/notebooks/${id}`)).notebook.sources.some(s => s.title === 'Animais.pdf' && !s.enabled), 'Source selection did not persist')
  await page.getByRole('textbox', { name: 'Mensagem para o Chat de IA', exact: true }).fill('Encontre informações sobre gatos')
  await page.getByRole('button', { name: 'Enviar mensagem', exact: true }).click()
  await page.getByText('Encontrei evidências de gatos nas fontes do caderno.', { exact: false }).first().waitFor()
  const evidenceTab = page.context().waitForEvent('page')
  await page.locator('.ai-md').getByRole('link', { name: '1', exact: true }).click()
  const evidencePage = await evidenceTab
  await evidencePage.locator('mark').waitFor()
  assert.match(await evidencePage.locator('mark').textContent(), /EVIDENCIA_TEXTO_FINAL/)
  await evidencePage.close()
  assert.match(captured, /EVIDENCIA_TEXTO_FINAL/)
  assert.doesNotMatch(captured, /EVIDENCIA_PDF_FINAL/)
  const conversations = (await request('/ai/conversations')).conversations
  assert.equal((await request(`/ai/conversations/${conversations[0].id}`)).conversation.notebookId, id)
  mkdirSync('artifacts/notebooks', { recursive: true })
  await page.screenshot({ path: 'artifacts/notebooks/desktop.png', fullPage: true })
  // Crash/restart with an unfinished source, not just an already completed notebook.
  await request(`/notebooks/${id}/sources`, 'POST', { kind: 'text', title: 'Retomada', text: 'Material de retomada. '.repeat(40000) + 'FIM_RETOMADA' })
  await waitFor(async () => (await request(`/notebooks/${id}`)).notebook.sources.some(s => s.title === 'Retomada' && s.progress > 0 && s.progress < 100), 'No durable progress checkpoint')
  await stop(); await start()
  assert.equal((await request(`/notebooks/${id}`)).notebook.sources.length, 3)
  await waitFor(async () => (await request(`/notebooks/${id}`)).notebook.sources.some(s => s.title === 'Retomada' && s.status === 'ready'), 'Queue did not resume after server restart')
  assert.equal((await request(`/notebooks/${id}`)).notebook.sources.find(s => s.title === 'Notas.txt').semanticStatus, 'ready')
  await page.reload()
  await page.getByRole('tab', { name: 'Conversas', exact: true }).click()
  await page.locator('.chat-conv-select').first().click()
  await page.getByText('Caderno ativo · respostas baseadas nas fontes selecionadas', { exact: true }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Gerenciar fontes', exact: true }).click()
  await page.getByRole('region', { name: 'Cadernos de análise' }).getByRole('button', { name: 'Adicionar fontes', exact: true }).waitFor()
  await page.waitForFunction(() => document.querySelector('.sidebar-visible')?.getBoundingClientRect().left >= 0)
  await page.screenshot({ path: 'artifacts/notebooks/mobile.png', fullPage: true })
  await page.getByRole('button', { name: 'Fechar menu', exact: true }).click()
  await page.setViewportSize({ width: 1440, height: 1000 })
  const { notebook: study } = await request('/notebooks', 'POST', { title: 'Materiais verificáveis' })
  await request(`/notebooks/${study.id}/sources`, 'POST', { kind: 'text', title: 'Fonte A', text: 'PARTE_INICIAL: Gatos são animais domésticos.\n' + 'Contexto de estudo. '.repeat(160) + '\nPARTE_FINAL: há exceções e lacunas.' })
  await request(`/notebooks/${study.id}/sources`, 'POST', { kind: 'text', title: 'Fonte B', text: 'POSICAO_FONTE_B: Gatos são felinos. O texto não informa datas.' })
  await waitFor(async () => (await request(`/notebooks/${study.id}`)).notebook.sources.every(source => source.status === 'ready'), 'Study sources not ready')
  // Reopen the panel to refresh its notebook list, then select a separate study notebook.
  await page.getByRole('tab', { name: 'Conversas', exact: true }).click()
  await page.getByRole('tab', { name: 'Cadernos', exact: true }).click()
  await page.locator('.notebook-panel select').first().selectOption(study.id)
  const beforeReading = generationRequests.length
  await page.getByRole('combobox', { name: 'Tipo de análise', exact: true }).selectOption('summary')
  await page.getByRole('button', { name: 'Iniciar resumo completo', exact: true }).click()
  await waitFor(async () => !await page.getByRole('button', { name: 'Parar geração', exact: true }).count() && await page.locator('.chat-turn.is-assistant').count() > 0, 'Full summary not completed')
  assert.ok(generationRequests.slice(beforeReading).some(body => body.includes('PARTE_INICIAL')))
  assert.ok(generationRequests.slice(beforeReading).some(body => body.includes('PARTE_FINAL')))
  assert.ok(generationRequests.slice(beforeReading).some(body => body.includes('POSICAO_FONTE_B')))
  await page.getByRole('combobox', { name: 'Tipo de análise', exact: true }).selectOption('compare')
  await page.getByRole('combobox', { name: 'Formato do resultado', exact: true }).selectOption('table')
  await page.getByRole('button', { name: 'Iniciar comparação', exact: true }).click()
  await page.getByRole('region', { name: 'Quadro comparativo', exact: true }).waitFor()
  await page.getByText('Síntese de cada fonte consultada', { exact: true }).waitFor()
  await page.screenshot({ path: 'artifacts/notebooks/comparison.png', fullPage: true })
  await page.locator('.chat-turn.is-assistant').last().getByRole('button', { name: 'Criar flashcards', exact: true }).click()
  await page.getByRole('button', { name: 'Revisar e salvar flashcards', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Revisar e salvar flashcards', exact: true }).click()
  const review = page.getByRole('dialog', { name: 'Revisar flashcards', exact: true })
  await review.getByLabel('Baralho', { exact: true }).fill('Estudo verificado')
  await review.getByRole('textbox', { name: 'Pergunta do cartão 1', exact: true }).fill('Pergunta revisada pelo usuário')
  await review.getByRole('button', { name: 'Salvar flashcards', exact: true }).click()
  await page.getByText('1 flashcards salvos; 0 duplicados ignorados.', { exact: true }).waitFor()
  const cards = (await request('/flashcards?deck=Estudo%20verificado')).cards
  assert.equal(cards[0].front, 'Pergunta revisada pelo usuário')
  assert.match(cards[0].back, /\/api\/notebooks\/.*\/chunks\//)
  await page.locator('.chat-turn.is-assistant').last().getByRole('button', { name: 'Salvar como nota', exact: true }).click()
  await page.locator('.tiptap-body a[href*="/api/notebooks/"]').first().waitFor()
  assert.deepEqual(errors, [])
  assert.ok(!/\[FATAL|http\.unhandled/.test(logs), logs)
  console.log('Notebook browser verification passed: imports, retrieval, restart, full summaries, comparison tables, evidence highlights, reviewed flashcards and saved notes with references.')
} catch (error) {
  if (browser) await browser.contexts()[0]?.pages()[0]?.screenshot({ path: 'artifacts/notebooks/failure.png', fullPage: true }).catch(() => {})
  console.error(logs.slice(-8000)); throw error
} finally {
  await browser?.close(); await stop(); upstream.closeAllConnections()
  await new Promise(resolve => upstream.close(resolve))
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-notebook-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
