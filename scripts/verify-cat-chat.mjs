import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { createServer as createHTTPServer } from 'node:http'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const directory = mkdtempSync(join(tmpdir(), 'cat-chat-browser-'))
const socket = createServer()
socket.listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve, reject) => socket.close((error) => (error ? reject(error) : resolve())))
const base = `http://127.0.0.1:${port}`

let aiCalls = 0
let aiBehavior = 'ok'
let lastPayload = null

const aiFixture = createHTTPServer(async (req, res) => {
  aiCalls++
  if (aiBehavior === 'http') { res.writeHead(500).end('PRIVATE_PROVIDER_ERROR'); return }
  if (req.url === '/api/version') { res.end(JSON.stringify({ version: '0.30.0' })); return }
  if (req.url === '/api/ps') { res.end(JSON.stringify({ models: [] })); return }
  if (req.url === '/api/show') { req.resume(); res.end(JSON.stringify({ thinking: { values: [false, true], default: true },
    model_info: { 'general.architecture': 'llama', 'llama.context_length': 4096 } })); return }
  if (req.url === '/api/tags') {
    res.setHeader('content-type', 'application/json')
    res.end(
      JSON.stringify({
        models: [
          { name: 'fixture:one', size: 1000 },
          { name: 'fixture:two', size: 2000 }
        ]
      })
    )
    return
  }
  let raw = ''
  for await (const chunk of req) raw += chunk
  try {
    lastPayload = JSON.parse(raw)
  } catch {
    lastPayload = null
  }
  res.setHeader('content-type', 'application/json')
  res.setHeader('content-type', 'application/x-ndjson')
  if (aiBehavior === 'slow') {
    res.write(JSON.stringify({ message: { content: 'Resposta parcial lenta ' }, done: false }) + '\n')
    return
  }
  const modelUsed = lastPayload?.model || 'fixture:one'
  const reply = [
    `### Resposta (${modelUsed})`,
    '',
    'Fórmula inline $E = mc^2$ e bloco matemático:',
    '',
    '$$',
    '\\int_0^1 x^2 dx = \\frac{1}{3}',
    '$$',
    '',
    '```typescript',
    'export const dobro = (x: number) => x * 2;',
    '```',
    '',
    '| Chave | Valor |',
    '| --- | --- |',
    '| Modelo | ' + modelUsed + ' |',
    '',
    'Segurança XSS: <script>window.__catChatXSS = true</script>'
  ].join('\n')

  const mid = Math.floor(reply.length / 2)
  res.write(JSON.stringify({ message: { content: reply.slice(0, mid) }, done: false }) + '\n')
  res.end(JSON.stringify({ message: { content: reply.slice(mid) }, done: true }) + '\n')
})

aiFixture.listen(0, '127.0.0.1')
await once(aiFixture, 'listening')
const aiEndpoint = `http://127.0.0.1:${aiFixture.address().port}`

const server = spawn(process.execPath, ['server/dist/index.js'], {
  cwd: root,
  env: {
    ...process.env,
    CATSTUDY_MODE: 'PERSONAL_LOCAL',
    CATSTUDY_LOCAL_OWNER_ID: '',
    DATA_DIR: directory,
    PORT: String(port),
    HOST: '127.0.0.1',
    PUBLIC_ORIGIN: base,
    COOKIE_SECURE: 'false',
    CATSTUDY_AI_ENDPOINTS: aiEndpoint,
    CATSTUDY_AI_TIMEOUT_MS: '4000'
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true
})

let logs = ''
let browser
server.stdout.on('data', (v) => {
  logs += v
})
server.stderr.on('data', (v) => {
  logs += v
})

try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(`Servidor encerrou: ${logs}`)
    try {
      ready = (await fetch(`${base}/api/health`)).ok
    } catch {}
    if (ready) break
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(ready, 'Servidor temporário não iniciou')

  const createdNote = await fetch(`${base}/api/pages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ title: 'Nota de Estudo Principal' })
  })
  assert.ok(createdNote.ok)

  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {})
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)

  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`)
  })

  await page.goto(base)
  await page.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()

  // Verify Cat Hub branding and simplified 4-item navigation in the left sidebar
  await page.locator('.brand-words').getByText('Cat Hub', { exact: true }).waitFor()
  assert.equal(await page.locator('#app-sidebar .sidebar-tools').count(), 0)

  // Open the note in Tiptap editor and confirm no automatic AI suggestions appear while typing
  await page.getByRole('button', { name: 'Nota de Estudo Principal' }).first().click()
  const noteEditor = page.getByRole('textbox', { name: 'Conteúdo do editor', exact: true })
  await noteEditor.waitFor()
  await noteEditor.fill('Anotação limpa sem interferência automática de IA.')
  assert.equal(aiCalls, 0, 'Digitar no Tiptap não deve acionar chamadas de IA')

  // 1. Open Cat Chat Lateral on the right while the note stays in the center
  await page.getByRole('button', { name: 'Alternar Cat Chat lateral', exact: true }).click()
  const lateralPanel = page.locator('.cat-chat-lateral')
  await lateralPanel.waitFor()
  // Confirm no heavy configuration card is shown inside the chat — only the discrete notice
  assert.equal(await lateralPanel.locator('.chat-settings-section').count(), 0)
  await lateralPanel
    .getByText('Nenhuma IA ativa. Continue em modo manual ou escolha um modelo.')
    .waitFor()
  assert.equal(aiCalls, 0, 'Abrir o Cat Chat lateral não deve chamar o provedor')

  // Test manual message in a temporary conversation while AI is OFF
  await lateralPanel.getByLabel('Mensagem do Cat Chat').fill('Lembrete manual com IA OFF')
  await lateralPanel.getByRole('button', { name: 'Registrar mensagem manual' }).click()
  await lateralPanel
    .locator('.chat-thread-list')
    .getByText('Lembrete manual com IA OFF', { exact: true })
    .waitFor()
  assert.equal(aiCalls, 0)

  // 2. Click discrete "escolha um modelo" link to open CONFIGURAÇÕES > CAT CHAT / IA
  await lateralPanel.getByRole('button', { name: 'escolha um modelo', exact: true }).click()
  const settingsDialog = page.getByRole('dialog', { name: 'Configurações e dados' })
  await settingsDialog.waitFor()
  await settingsDialog.getByLabel('Modo do Cat Chat').selectOption('LOCAL_SERVER')
  await settingsDialog.getByLabel('Endpoint aprovado do Cat Chat').selectOption(aiEndpoint)
  await settingsDialog
    .getByRole('checkbox', { name: /Autorizo o Cat Chat a usar o runtime local/ })
    .check()
  await settingsDialog.getByRole('button', { name: 'Salvar configuração do Cat Chat' }).click()
  await settingsDialog.getByRole('button', { name: 'Listar modelos do Cat Chat' }).click()
  await settingsDialog.getByLabel('Modelo padrão do Cat Chat').selectOption('fixture:one')
  await settingsDialog.getByRole('button', { name: 'Salvar configuração do Cat Chat' }).click()
  await settingsDialog.getByText('LOCAL · fixture:one').first().waitFor()
  await settingsDialog.getByRole('checkbox', { name: /Habilitar armazenamento persistente/ }).check()
  await settingsDialog.getByRole('button', { name: 'Salvar persistência do Cat Chat' }).click()
  const beforeManager = aiCalls
  await settingsDialog.getByRole('button', { name: 'Cat Chat · Modelos', exact: true }).click()
  const chatManager = page.getByRole('dialog', { name: 'Cat Chat · Modelos', exact: true })
  await chatManager.getByText('LOCAL_SERVER', { exact: true }).waitFor()
  assert.equal(aiCalls, beforeManager, 'Opening manager must not contact runtime')
  await chatManager.getByRole('button', { name: 'Verificar runtime', exact: true }).click()
  await chatManager.getByText('fixture:one', { exact: true }).waitFor()
  assert.equal((await (await fetch(`${base}/api/ai/settings`)).json()).settings.mode, 'OFF')
  await page.keyboard.press('Escape')
  await chatManager.waitFor({ state: 'hidden' })

  await page.keyboard.press('Escape')
  await settingsDialog.waitFor({ state: 'hidden' })

  // Create a new persistent conversation in lateral mode and generate a streaming response
  await lateralPanel.getByRole('button', { name: 'Nova conversa no Cat Chat' }).click()
  await page.waitForFunction(() => document.querySelector('.cat-chat-lateral select[aria-label="Modelo da conversa"]')?.value === 'fixture:one')
  await lateralPanel.getByLabel('Modelo da conversa').selectOption('')
  await lateralPanel.getByLabel('Mensagem do Cat Chat').fill('No model must not send')
  await lateralPanel.getByText('Nenhum modelo selecionado.', { exact: true }).waitFor()
  assert.equal(await lateralPanel.getByRole('button', { name: 'Enviar e gerar' }).isDisabled(), true)
  await lateralPanel.getByLabel('Modelo da conversa').selectOption('fixture:one')

  await lateralPanel.getByLabel('Mensagem do Cat Chat').fill('Explique energia e integrais')
  assert.equal(await lateralPanel.locator('.chat-inline-consent').count(), 0)
  await lateralPanel.getByRole('button', { name: 'Enviar e gerar' }).click()
  await lateralPanel.locator('.chat-thread-list').getByText('Resposta (fixture:one)').waitFor()

  mkdirSync(join(root, 'artifacts'), { recursive: true })
  await page.screenshot({
    path: join(root, 'artifacts/cat-chat-lateral-desktop-light.png'),
    fullPage: true,
    animations: 'disabled'
  })

  // 3. Expand from Lateral to Expanded Center Workspace
  await lateralPanel.getByRole('button', { name: 'Expandir Cat Chat', exact: true }).click()
  await page.locator('.cat-chat-workspace').waitFor()
  assert.equal(
    await page.locator('.cat-chat-lateral').count(),
    0,
    'O painel lateral deve recolher ao expandir para evitar conversa duplicada'
  )

  // Verify the exact same conversation and message history are shown in Expanded mode
  await page.locator('.chat-thread-list').getByText('Explique energia e integrais', { exact: true }).waitFor()
  await page.locator('.chat-thread-list').getByText('Resposta (fixture:one)').waitFor()

  // Verify Markdown, Code block, Math (inline & block), Table and XSS safety
  assert.ok((await page.locator('.chat-math-inline').count()) >= 1)
  assert.ok((await page.locator('.chat-math-block').count()) >= 1)
  assert.ok((await page.locator('.chat-code-block').count()) >= 1)
  assert.ok((await page.locator('.chat-table-wrap table').count()) >= 1)
  assert.equal(await page.evaluate(() => window.__catChatXSS), undefined)

  // Verify Cat Study AI remained OFF (independent settings)
  const studyAISettings = await (await fetch(`${base}/api/ai/settings`)).json()
  assert.equal(studyAISettings.settings.mode, 'OFF')

  // 4. Switch conversation model to fixture:two and regenerate last response
  await page.locator('.cat-chat-topbar').getByLabel('Modelo da conversa').selectOption('fixture:two')
  await page.getByRole('button', { name: 'Regenerar resposta' }).click()
  await page.locator('.chat-thread-list').getByText('Resposta (fixture:two)').last().waitFor()

  // Provider failure keeps the draft and saved user message; retry is an explicit action.
  aiBehavior = 'http'
  await page.getByLabel('Mensagem do Cat Chat').fill('Draft preserved after provider failure')
  await page.getByRole('button', { name: 'Enviar e gerar', exact: true }).click()
  await page.locator('.chat-error-line').waitFor()
  assert.equal(await page.getByLabel('Mensagem do Cat Chat').inputValue(), 'Draft preserved after provider failure')
  assert.doesNotMatch(await page.locator('.chat-error-line').innerText(), /PRIVATE_PROVIDER_ERROR/)
  aiBehavior = 'ok'
  await page.getByRole('button', { name: 'Gerar resposta para esta mensagem', exact: true }).click()
  await page.getByText('Resposta concluída e registrada.', { exact: true }).waitFor()

  // 5. Test streaming cancellation
  aiBehavior = 'slow'
  await page.getByLabel('Mensagem do Cat Chat').fill('Pergunta que será cancelada')
  await page.getByRole('button', { name: 'Enviar e gerar' }).click()
  await page.getByText('Resposta parcial lenta').waitFor()
  await page.getByRole('button', { name: 'Cancelar geração' }).first().click()
  await page.getByText(/Geração cancelada/).waitFor()
  aiBehavior = 'ok'

  // 6. Rename conversation and export Markdown/JSON via discrete header actions menu (...)
  await page.locator('.chat-actions-menu summary').click()
  await page.getByRole('menuitem', { name: 'Renomear', exact: true }).click()
  await page.getByLabel('Título da conversa', { exact: true }).fill('Estudo de Cálculo e IA')
  await page.getByRole('button', { name: 'Salvar título', exact: true }).click()
  await page.getByRole('heading', { name: 'Estudo de Cálculo e IA', exact: true }).waitFor()

  // Search in conversation history
  await page.getByLabel('Buscar no histórico do chat').fill('Cálculo')
  await page
    .locator('.chat-conv-list')
    .getByText('Estudo de Cálculo e IA', { exact: true })
    .waitFor()
  await page.getByLabel('Buscar no histórico do chat').fill('')

  // Export Markdown & JSON via discrete menu
  await page.locator('.chat-actions-menu summary').click()
  const [mdDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Exportar Markdown', exact: true }).click()
  ])
  const mdText = readFileSync(await mdDownload.path(), 'utf8')
  assert.match(mdText, /# Estudo de Cálculo e IA/)
  assert.match(mdText, /fixture:two/)

  await page.locator('.chat-actions-menu summary').click()
  const [jsonDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Exportar JSON', exact: true }).click()
  ])
  const jsonContent = JSON.parse(readFileSync(await jsonDownload.path(), 'utf8'))
  assert.equal(jsonContent.format, 'cat-chat-conversation')
  assert.equal(jsonContent.conversation.title, 'Estudo de Cálculo e IA')

  // Capture desktop screenshots (light and dark)
  await page.screenshot({
    path: join(root, 'artifacts/cat-chat-expanded-desktop-light.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.getByRole('button', { name: 'Trocar tema' }).click()
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark')
  await page.screenshot({
    path: join(root, 'artifacts/cat-chat-expanded-desktop-dark.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.getByRole('button', { name: 'Trocar tema' }).click()

  // 7. Mobile viewport (390x844): Expanded and Lateral in dedicated full-screen views
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({
    path: join(root, 'artifacts/cat-chat-expanded-mobile-light.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.getByRole('button', { name: 'Trocar tema' }).click()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({
    path: join(root, 'artifacts/cat-chat-expanded-mobile-dark.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.getByRole('button', { name: 'Trocar tema' }).click()

  // Switch back to Lateral mode on mobile -> opens full-screen Dialog
  await page.getByRole('button', { name: 'Modo lateral' }).click()
  const mobileDialog = page.getByRole('dialog', { name: 'Cat Chat', exact: true })
  await mobileDialog.waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({
    path: join(root, 'artifacts/cat-chat-lateral-mobile-light.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.keyboard.press('Escape')
  await mobileDialog.waitFor({ state: 'hidden' })

  // 8. Reload and verify persistent history survives reload, opening via main sidebar navigation
  await page.setViewportSize({ width: 1440, height: 1000 })
  const beforeReload = aiCalls
  await page.reload()
  await page.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()
  await page.locator('.app-navigation').getByRole('button', { name: 'Cat Chat', exact: true }).click()
  await page.getByRole('heading', { name: 'Estudo de Cálculo e IA', exact: true }).waitFor()
  await page.locator('.chat-thread-list').getByText('Resposta (fixture:two)').last().waitFor()

  assert.equal(aiCalls, beforeReload, 'Reload/navigation must not auto-send or probe runtime')

  // Delete temporary conversation from the sidebar list
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: /Excluir Lembrete manual/ }).click()

  // Revoking the saved provider grant leaves manual chat available and sends nothing to Ollama.
  await page.getByRole('button', { name: 'Configurações', exact: true }).last().click()
  await settingsDialog.getByLabel('Modo do Cat Chat').selectOption('OFF')
  await settingsDialog.getByRole('button', { name: 'Salvar configuração do Cat Chat', exact: true }).click()
  await settingsDialog.getByText('OFF · IA desligada', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Fechar configurações', exact: true }).click()
  const callsAfterRevocation = aiCalls
  await page.getByLabel('Mensagem do Cat Chat').fill('Manual after revocation')
  await page.getByRole('button', { name: 'Registrar mensagem manual', exact: true }).click()
  await page.locator('.chat-thread-list').getByText('Manual after revocation', { exact: true }).waitFor()
  assert.equal(aiCalls, callsAfterRevocation)
  assert.equal((await (await fetch(`${base}/api/chat/settings`)).json()).settings.mode, 'OFF')

  assert.deepEqual(errors, [])
  console.log(
    'Cat Chat V1 browser OK: Cat Hub branding, clean sidebar, settings in modal, lateral/expandido, persistência, streaming, Markdown/código/matemática/XSS, IA OFF discreto, desktop/mobile e temas.'
  )
} finally {
  await browser?.close()
  aiFixture.closeAllConnections()
  await new Promise((resolve) => aiFixture.close(resolve))
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-chat-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
