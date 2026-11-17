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
const directory = mkdtempSync(join(tmpdir(), 'lm-curriculum-browser-'))
const socket = createServer()
socket.listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve, reject) => socket.close((error) => (error ? reject(error) : resolve())))
const base = `http://127.0.0.1:${port}`
// A deterministic Ollama-compatible fixture; never downloads or runs a real model.
let aiCalls = 0,
  aiBehavior = 'ok'
const aiFixture = createHTTPServer(async (req, res) => {
  aiCalls++
  if (req.url === '/api/tags') {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ models: [{ name: 'fixture:tiny', size: 1000 }] }))
    return
  }
  for await (const _chunk of req) {
    /* Drain request without logging prompts. */
  }
  res.setHeader('content-type', 'application/x-ndjson')
  res.write(JSON.stringify({ message: { content: 'Texto corrigido ' }, done: false }) + '\n')
  if (aiBehavior === 'slow') return
  if (aiBehavior === 'disconnect') {
    res.end()
    return
  }
  res.end(JSON.stringify({ message: { content: 'com segurança.' }, done: true }) + '\n')
})
aiFixture.listen(0, '127.0.0.1')
await once(aiFixture, 'listening')
const aiEndpoint = `http://127.0.0.1:${aiFixture.address().port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  cwd: root,
  env: {
    ...process.env,
    CATSTUDY_MODE: 'AUTHENTICATED',
    DATA_DIR: directory,
    PORT: String(port),
    HOST: '127.0.0.1',
    PUBLIC_ORIGIN: base,
    COOKIE_SECURE: 'false',
    CATSTUDY_AI_ENDPOINTS: aiEndpoint,
    CATSTUDY_AI_TIMEOUT_MS: '2000'
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true
})
let logs = '',
  browser
server.stdout.on('data', (value) => {
  logs += value
})
server.stderr.on('data', (value) => {
  logs += value
})
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(`Servidor de teste encerrou: ${logs}`)
    try {
      ready = (await fetch(`${base}/api/health`)).ok
    } catch {}
    if (ready) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.ok(ready, 'Servidor temporário não iniciou')
  const setup = await fetch(`${base}/api/auth/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ username: 'preview', password: 'preview-local-only-123' })
  })
  assert.equal(setup.status, 201)
  const cookie = setup.headers.get('set-cookie').split(';')[0]
  async function api(path, method = 'GET', data) {
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers: { cookie, 'content-type': 'application/json', origin: base },
      ...(data ? { body: JSON.stringify(data) } : {})
    })
    assert.ok(response.ok, await response.clone().text())
    return response.json()
  }
  const areas = (await api('/curriculum/items')).items
  let parentId = areas[0].id,
    lessonId = '',
    subjectId = ''
  for (const [kind, title] of [
    ['subject', 'Desenvolvimento de software'],
    ['course', 'TypeScript na prática'],
    ['module', 'Fundamentos'],
    ['lesson', 'Tipos e funções'],
    ['topic', 'Criar uma função tipada']
  ]) {
    parentId = (
      await api('/curriculum/items', 'POST', {
        kind,
        title,
        parentId,
        description: 'Objetivos e atividades para uma formação contínua.',
        tags: ['TypeScript'],
        ...(kind === 'topic'
          ? { status: 'studying', topicType: 'activity', estimatedMinutes: 45 }
          : {})
      })
    ).item.id
    if (kind === 'lesson') lessonId = parentId
    if (kind === 'subject') subjectId = parentId
  }
  const referencePage = (await api('/pages', 'POST', { title: 'Referência de TypeScript' })).page
  await api('/pages', 'POST', { title: 'Nota de navegação concorrente' })
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {})
  })
  const browserContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await browserContext.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  const scriptsLoaded = []
  page.on('request', (request) => {
    if (request.resourceType() === 'script') scriptsLoaded.push(request.url())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (response) => {
    if (response.status() >= 500) errors.push(`${response.status()} ${response.url()}`)
  })
  await page.goto(base)
  await page.getByLabel('Nome de usuário').fill('preview')
  await page.getByLabel('Senha', { exact: true }).fill('preview-local-only-123')
  await page.getByRole('button', { name: 'Entrar no LM Study' }).click()
  await page.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()
  const brokenPage = await page.context().newPage()
  await brokenPage.goto(base)
  await brokenPage.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()
  await brokenPage.route('**/Dashboard-*.js', (route) => route.abort())
  await brokenPage.getByRole('button', { name: 'Painel de aprendizagem', exact: true }).click()
  await brokenPage
    .getByRole('heading', { name: 'Não foi possível abrir Painel', exact: true })
    .waitFor()
  await brokenPage.getByRole('button', { name: 'Voltar à Biblioteca', exact: true }).click()
  await brokenPage.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()
  await brokenPage.close()
  await page.waitForLoadState('networkidle')
  assert.equal(
    scriptsLoaded.some((url) => /EditorPaneImpl-|Dashboard-/.test(url)),
    false,
    'Editor e painel devem ficar fora do carregamento inicial'
  )
  const settingsButton = page.getByRole('button', { name: 'Configurações', exact: true }).last()
  await settingsButton.click()
  const settingsDialog = page.getByRole('dialog', { name: 'Configurações e dados' })
  await settingsDialog.waitFor()
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab')
    assert.equal(
      await settingsDialog.evaluate((element) => element.contains(document.activeElement)),
      true
    )
  }
  await page.keyboard.press('Escape')
  await settingsDialog.waitFor({ state: 'hidden' })
  assert.equal(await settingsButton.evaluate((element) => element === document.activeElement), true)
  await page.getByRole('button', { name: 'Atalhos de teclado', exact: true }).click()
  await page.getByRole('dialog', { name: 'Atalhos de teclado', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  assert.equal(
    await page
      .getByLabel('Buscar páginas')
      .evaluate((element) => element === document.activeElement),
    true
  )
  await page.getByLabel('Buscar páginas').fill('termo-inexistente-no-teste')
  await page
    .getByText('Nenhuma página encontrada. Tente outro termo ou remova os filtros.', {
      exact: true
    })
    .waitFor()
  await page.getByLabel('Buscar páginas').fill('')
  assert.equal(aiCalls, 0)
  await page.getByRole('button', { name: 'Abrir CatStudy AI', exact: true }).click()
  await page.getByText('OFF · IA desligada', { exact: true }).waitFor()
  assert.equal(aiCalls, 0)
  await page.getByRole('button', { name: 'Recolher CatStudy AI', exact: true }).click()
  async function enableAI() {
    await page.getByRole('button', { name: 'Abrir CatStudy AI', exact: true }).click()
    await page.getByRole('button', { name: 'Configurar CatStudy AI', exact: true }).click()
    await page.getByLabel('Modo de IA', { exact: true }).selectOption('LOCAL_SERVER')
    assert.equal(
      await page
        .getByRole('button', { name: 'Salvar configuração de IA', exact: true })
        .isDisabled(),
      true
    )
    await page.getByRole('checkbox', { name: /Autorizo o envio ao servidor próprio/ }).check()
    assert.equal(
      await page.getByRole('checkbox', { name: /Guardar histórico de IA/ }).isChecked(),
      false
    )
    await page.screenshot({
      path: join(root, 'artifacts/ai-config-desktop.png'),
      fullPage: true,
      animations: 'disabled'
    })
    await page.getByRole('button', { name: 'Salvar configuração de IA', exact: true }).click()
    await page
      .getByRole('button', { name: 'Verificar conexão e listar modelos', exact: true })
      .click()
    await page.getByLabel('Modelo instalado', { exact: true }).selectOption('fixture:tiny')
    await page.getByRole('button', { name: 'Salvar configuração de IA', exact: true }).click()
      await page.getByRole('button', { name: 'Fechar configurações', exact: true }).click()
    await page.getByText('Ollama no servidor próprio · fixture:tiny', { exact: true }).waitFor()
  }
  const readNavigation = () =>
    page.locator('.app-navigation button').evaluateAll((buttons) =>
      buttons.map((button) => ({
        label: button.textContent.trim(),
        y: Math.round(button.getBoundingClientRect().y),
        width: Math.round(button.getBoundingClientRect().width)
      }))
    )
  const libraryNavigation = await readNavigation()
  assert.equal(
    await page.locator('#app-sidebar').evaluate((element) => element.getBoundingClientRect().width),
    274
  )
  assert.deepEqual(
    libraryNavigation.map(({ label }) => label),
    ['Biblioteca', 'Plano de ensino', 'Painel de aprendizagem', 'Cat Chat']
  )
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light')
  mkdirSync(join(root, 'artifacts'), { recursive: true })
  await page.screenshot({ path: join(root, 'artifacts/library-desktop.png'), fullPage: true })
  // Verify drag-resizing and double-click reset on left panel
  const leftResizer = page.locator('.panel-resizer-left')
  const resizerBox = await leftResizer.boundingBox()
  const startX = resizerBox.x + resizerBox.width / 2
  await page.mouse.move(startX, resizerBox.y + 200)
  await page.mouse.down()
  await page.mouse.move(startX + 46, resizerBox.y + 200)
  await page.mouse.up()
  assert.equal(
    Math.round(
      await page.locator('#app-sidebar').evaluate((element) => element.getBoundingClientRect().width)
    ),
    320
  )
  await leftResizer.dblclick()
  assert.equal(
    Math.round(
      await page.locator('#app-sidebar').evaluate((element) => element.getBoundingClientRect().width)
    ),
    274
  )
  // Verify independent left/right panel toggles and preserved collapsed state across module navigation
  await page.getByRole('button', { name: 'Recolher painel lateral', exact: true }).click()
  assert.equal(
    await page.locator('#app-sidebar').evaluate((element) => element.getBoundingClientRect().width),
    0
  )
  assert.equal(await page.locator('#app-sidebar').evaluate((element) => element.inert), true)
  await page.getByRole('button', { name: 'Alternar painel de IA', exact: true }).click()
  await page.getByText('OFF · IA desligada', { exact: true }).waitFor()
  const rightResizer = page.locator('.panel-resizer-right')
  const rightBox = await rightResizer.boundingBox()
  const rightStartX = rightBox.x + rightBox.width / 2
  await page.mouse.move(rightStartX, rightBox.y + 200)
  await page.mouse.down()
  await page.mouse.move(rightStartX - 40, rightBox.y + 200)
  await page.mouse.up()
  assert.equal(
    Math.round(
      await page.locator('.ai-panel').evaluate((element) => element.getBoundingClientRect().width)
    ),
    420
  )
  await rightResizer.dblclick()
  assert.equal(
    Math.round(
      await page.locator('.ai-panel').evaluate((element) => element.getBoundingClientRect().width)
    ),
    380
  )
  // Separators must be reachable by Tab and support resizing without a mouse.
  assert.equal(await rightResizer.getAttribute('tabindex'), '0')
  await rightResizer.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  assert.equal(await rightResizer.evaluate((element) => element === document.activeElement), true)
  await page.keyboard.press('ArrowLeft')
  assert.equal(
    Math.round(await page.locator('.ai-panel').evaluate((element) => element.getBoundingClientRect().width)),
    396
  )
  await page.keyboard.press('Home')
  assert.equal(
    Math.round(await page.locator('.ai-panel').evaluate((element) => element.getBoundingClientRect().width)),
    380
  )
  await page.screenshot({
    path: join(root, 'artifacts/workspace-left-collapsed-ai-open.png'),
    fullPage: true
  })
  await page.keyboard.press('Alt+Shift+Digit2')
  await page.getByRole('heading', { name: 'Seu plano de ensino', exact: true }).waitFor()
  assert.equal(
    await page.locator('#app-sidebar').evaluate((element) => element.getBoundingClientRect().width),
    0
  )
  await page.getByRole('button', { name: 'Alternar painel de IA', exact: true }).click()
  await page.keyboard.press('Alt+Shift+Digit1')
  await page.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()
  assert.equal(
    await page.locator('#app-sidebar').evaluate((element) => element.getBoundingClientRect().width),
    0
  )
  await page.getByRole('button', { name: 'Expandir painel lateral', exact: true }).click()
  assert.equal(
    await page.locator('#app-sidebar').evaluate((element) => element.getBoundingClientRect().width),
    274
  )
  await page.setViewportSize({ width: 390, height: 844 })
  const mobileMenu = page.getByRole('button', { name: 'Abrir menu', exact: true })
  await mobileMenu.click()
  const drawer = page.getByRole('dialog', { name: 'Menu lateral', exact: true })
  await drawer.waitFor()
  assert.equal(await page.locator('.workspace').evaluate((element) => element.inert), true)
  await page.keyboard.press('Shift+Tab')
  assert.equal(await drawer.evaluate((element) => element.contains(document.activeElement)), true)
  await page.keyboard.press('Escape')
  assert.equal(await mobileMenu.evaluate((element) => element === document.activeElement), true)
  assert.equal(await page.locator('#app-sidebar').evaluate((element) => element.inert), true)
  await page.keyboard.press('Control+k')
  await page.getByRole('dialog', { name: 'Menu lateral', exact: true }).waitFor()
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === 'Buscar páginas'
  )
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({
    path: join(root, 'artifacts/library-mobile.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.getByRole('button', { name: 'Referência de TypeScript', exact: true }).click()
  const noteEditor = page.getByRole('textbox', { name: 'Conteúdo do editor', exact: true })
  await noteEditor.waitFor()
  const noteEndpoint = `${base}/api/pages/${referencePage.id}`
  let releaseLateNote
  const noteGate = new Promise((resolve) => {
    releaseLateNote = resolve
  })
  await page.route(noteEndpoint, async (route) => {
    if (route.request().method() === 'GET') await noteGate
    await route.continue()
  })
  const lateNote = page.waitForResponse(
    (response) => response.url() === noteEndpoint && response.request().method() === 'GET'
  )
  await page.getByRole('button', { name: 'Referência de TypeScript', exact: true }).click()
  await page.getByRole('button', { name: 'Nota de navegação concorrente', exact: true }).click()
  await page.getByLabel('Título da página', { exact: true }).waitFor()
  releaseLateNote()
  await lateNote
  await page.waitForLoadState('networkidle')
  assert.equal(
    await page.getByLabel('Título da página', { exact: true }).inputValue(),
    'Nota de navegação concorrente'
  )
  await page.unroute(noteEndpoint)
  await page.getByRole('button', { name: 'Referência de TypeScript', exact: true }).click()
  await noteEditor.waitFor()
  await page.route(noteEndpoint, (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Falha temporária de teste' })
        })
      : route.continue()
  )
  await noteEditor.fill('Texto salvo após recuperar a conexão.')
  await page.getByRole('button', { name: 'Tentar salvar novamente', exact: true }).waitFor()
  await page.unroute(noteEndpoint)
  await page.getByRole('button', { name: 'Tentar salvar novamente', exact: true }).click()
  await page.locator('.save-badge.saved').waitFor()
  await page.getByText('Falha temporária de teste', { exact: true }).waitFor({ state: 'hidden' })
  assert.match(
    JSON.stringify((await api(`/pages/${referencePage.id}`)).page.content),
    /Texto salvo após recuperar/
  )
  let releaseSave
  const saveGate = new Promise((resolve) => {
    releaseSave = resolve
  })
  let reportStarted
  const saveStarted = new Promise((resolve) => {
    reportStarted = resolve
  })
  await page.route(noteEndpoint, async (route) => {
    if (route.request().method() === 'PATCH') {
      reportStarted()
      await saveGate
    }
    await route.continue()
  })
  await noteEditor.fill('Última edição deve entrar no backup.')
  await settingsButton.click()
  let prematureDownload = false
  const watchDownload = () => {
    prematureDownload = true
  }
  page.once('download', watchDownload)
  const backupDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar backup', exact: true }).click()
  await saveStarted
  assert.equal(prematureDownload, false, 'Backup precisa aguardar a gravação')
  releaseSave()
  const latestBackup = JSON.parse(readFileSync(await (await backupDownload).path(), 'utf8'))
  assert.match(
    JSON.stringify(latestBackup.pages.find((item) => item.id === referencePage.id).content),
    /Última edição deve entrar/
  )
  await page.unroute(noteEndpoint)
  await page.keyboard.press('Escape')
  await noteEditor.fill('Markdown inclui a última edição.')
  const [markdownDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar Markdown', exact: true }).click()
  ])
  assert.match(
    readFileSync(await markdownDownload.path(), 'utf8'),
    /Markdown inclui a última edição/
  )
  await enableAI()
  await page
    .getByLabel('Mensagem ou instrução adicional', { exact: true })
    .fill('Rascunho de conversa em memória')
  await page.getByRole('button', { name: 'Recolher CatStudy AI', exact: true }).click()
  await page.getByRole('button', { name: 'Abrir CatStudy AI', exact: true }).click()
  assert.equal(
    await page.getByLabel('Mensagem ou instrução adicional', { exact: true }).inputValue(),
    'Rascunho de conversa em memória'
  )
  await page.getByLabel('Mensagem ou instrução adicional', { exact: true }).fill('')
  await page.getByRole('button', { name: 'Recolher CatStudy AI', exact: true }).click()
  const beforeAI = JSON.stringify((await api(`/pages/${referencePage.id}`)).page.content)
  await noteEditor.focus()
  await page.keyboard.press('Control+a')
  await page.getByRole('button', { name: 'IA: Corrigir seleção', exact: true }).click()
  await page.getByRole('heading', { name: 'Corrigir seleção', exact: true }).waitFor()
  assert.equal(
    await page.getByRole('button', { name: 'Gerar resposta', exact: true }).isDisabled(),
    true
  )
  await page.getByRole('checkbox', { name: /Autorizo enviar esta mensagem/ }).check()
  await page.getByRole('button', { name: 'Gerar resposta', exact: true }).click()
  const applyAI = page.getByRole('button', { name: 'Aplicar na seleção', exact: true })
  await applyAI.waitFor()
  assert.equal(await applyAI.isDisabled(), true)
  assert.equal(JSON.stringify((await api(`/pages/${referencePage.id}`)).page.content), beforeAI)
  await page.screenshot({
    path: join(root, 'artifacts/ai-desktop.png'),
    fullPage: true,
    animations: 'disabled'
  })
  const callsBeforeTheme = aiCalls
  await page.getByRole('button', { name: 'Trocar tema', exact: true }).click()
  await page.screenshot({
    path: join(root, 'artifacts/ai-desktop-dark.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.getByRole('button', { name: 'Trocar tema', exact: true }).click()
  assert.equal(aiCalls, callsBeforeTheme)
  await page.getByRole('checkbox', { name: /Revisei a prévia e autorizo/ }).check()
  await applyAI.click()
  await page.locator('.save-badge.saved').waitFor()
  assert.match(
    JSON.stringify((await api(`/pages/${referencePage.id}`)).page.content),
    /Texto corrigido com segurança/
  )
  // An editor changed after selection must reject applying a stale response.
  await page.getByRole('button', { name: 'Recolher CatStudy AI', exact: true }).click()
  await noteEditor.focus()
  await page.keyboard.press('Control+a')
  await page.getByRole('button', { name: 'IA: Resumir seleção', exact: true }).click()
  await page.getByRole('checkbox', { name: /Autorizo enviar esta mensagem/ }).check()
  await page.getByRole('button', { name: 'Gerar resposta', exact: true }).click()
  await applyAI.waitFor()
  await noteEditor.fill('Alteração manual preservada.')
  await page.getByRole('checkbox', { name: /Revisei a prévia e autorizo/ }).check()
  await applyAI.click()
  await page.getByRole('alert').filter({ hasText: 'O documento mudou' }).waitFor()
  assert.equal(await noteEditor.innerText(), 'Alteração manual preservada.')
  await page.getByRole('button', { name: 'Descartar seleção', exact: true }).click()
  aiBehavior = 'slow'
  await page
    .getByLabel('Mensagem ou instrução adicional', { exact: true })
    .fill('Explique esse assunto')
  await page.getByRole('checkbox', { name: /Autorizo enviar esta mensagem/ }).check()
  await page.getByRole('button', { name: 'Gerar resposta', exact: true }).click()
  await page.getByText('Recebendo resposta do modelo local…', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Cancelar geração', exact: true }).click()
  await page
    .getByText('Cancelado. O texto parcial não pode ser aplicado.', { exact: true })
    .waitFor()
  aiBehavior = 'disconnect'
  await page.getByLabel('Mensagem ou instrução adicional', { exact: true }).fill('Tente novamente')
  await page.getByRole('checkbox', { name: /Autorizo enviar esta mensagem/ }).check()
  await page.getByRole('button', { name: 'Gerar resposta', exact: true }).click()
  await page
    .getByRole('alert')
    .filter({ hasText: 'Conexão interrompida antes de concluir' })
    .waitFor()
  assert.equal(
    await page.getByLabel('Mensagem ou instrução adicional', { exact: true }).inputValue(),
    'Tente novamente'
  )
  aiBehavior = 'ok'
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('dialog', { name: 'CatStudy AI', exact: true }).waitFor()
  await page
    .getByLabel('Mensagem ou instrução adicional', { exact: true })
    .fill('Pergunta no celular')
  await page.getByRole('checkbox', { name: /Autorizo enviar esta mensagem/ }).check()
  await page.getByRole('button', { name: 'Gerar resposta', exact: true }).click()
  await page
    .getByText('Resposta gerada. Confira o conteúdo antes de usar.', { exact: true })
    .waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({
    path: join(root, 'artifacts/ai-mobile.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.keyboard.press('Escape')
  await page.getByRole('dialog', { name: 'CatStudy AI', exact: true }).waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.getByRole('button', { name: 'Abrir CatStudy AI', exact: true }).click()
  await page.getByRole('button', { name: 'Configurar CatStudy AI', exact: true }).click()
  await page.getByRole('checkbox', { name: /Guardar histórico de IA/ }).check()
  await page.getByRole('button', { name: 'Salvar configuração de IA', exact: true }).click()
  await page.getByRole('button', { name: 'Fechar configurações', exact: true }).click()
  await page
    .getByLabel('Mensagem ou instrução adicional', { exact: true })
    .fill('Pergunta com histórico autorizado')
  await page.getByRole('checkbox', { name: /Autorizo enviar esta mensagem/ }).check()
  await page.getByRole('button', { name: 'Gerar resposta', exact: true }).click()
  await page
    .getByText('Resposta gerada. Confira o conteúdo antes de usar.', { exact: true })
    .waitFor()
  const callsBeforeHistory = aiCalls
  await page.getByRole('button', { name: 'Ver histórico salvo', exact: true }).click()
  await page.locator('.ai-history details').waitFor()
  await page.locator('.ai-history summary').click()
  await page
    .locator('.ai-history')
    .getByText('Texto corrigido com segurança.', { exact: true })
    .waitFor()
  assert.equal(aiCalls, callsBeforeHistory)
  await page.getByRole('button', { name: 'Recolher CatStudy AI', exact: true }).click()
  const preferenceURL = `${base}/api/ai/settings`
  const oldPreferences = await api('/ai/settings')
  let releasePreferences
  const preferencesGate = new Promise((resolve) => {
    releasePreferences = resolve
  })
  await page.route(preferenceURL, async (route) => {
    if (route.request().method() === 'GET') {
      await preferencesGate
      await route.fulfill({ json: oldPreferences })
    } else await route.continue()
  })
  const latePreferences = page.waitForResponse(
    (response) => response.url() === preferenceURL && response.request().method() === 'GET'
  )
  await page.getByRole('button', { name: 'Abrir CatStudy AI', exact: true }).click()
  await page.getByRole('button', { name: 'Configurar CatStudy AI', exact: true }).click()
  await page.getByLabel('Modo de IA', { exact: true }).selectOption('OFF')
  await page.getByRole('button', { name: 'Salvar configuração de IA', exact: true }).click()
  await page.getByRole('button', { name: 'Fechar configurações', exact: true }).click()
  await page.getByText('OFF · IA desligada', { exact: true }).waitFor()
  const callsAfterOFF = aiCalls
  releasePreferences()
  await latePreferences
  await page.waitForLoadState('networkidle')
  await page.getByText('OFF · IA desligada', { exact: true }).waitFor()
  await page.unroute(preferenceURL)
  assert.equal(
    await page.getByRole('button', { name: 'Gerar resposta', exact: true }).isDisabled(),
    true
  )
  await page.getByRole('button', { name: 'Recolher CatStudy AI', exact: true }).click()
  assert.equal(aiCalls, callsAfterOFF)
  await page.getByRole('button', { name: 'Abrir CatStudy AI', exact: true }).click()
  const [aiExport] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar dados de IA', exact: true }).click()
  ])
  assert.equal(aiExport.suggestedFilename(), 'catstudy-ai.json')
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Excluir dados de IA', exact: true }).click()
  await page
    .getByText('Preferências e histórico de IA excluídos. IA desligada.', { exact: true })
    .waitFor()
  await page.getByRole('button', { name: 'Recolher CatStudy AI', exact: true }).click()
  await noteEditor.fill('Leitura e edição com foco visível.')
  await page.keyboard.press('Control+a')
  await page.getByRole('button', { name: 'Negrito', exact: true }).click()
  assert.equal(
    await page.getByRole('button', { name: 'Negrito', exact: true }).getAttribute('aria-pressed'),
    'true'
  )
  await page.keyboard.press('Control+s')
  await page.locator('.save-badge.saved').waitFor()
  await page.screenshot({
    path: join(root, 'artifacts/editor-desktop.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Detalhes da página', exact: true }).click()
  const details = page.getByRole('dialog', { name: 'Detalhes da página', exact: true })
  await details.waitFor()
  await page.getByLabel('ETIQUETAS', { exact: true }).fill('Leitura, Revisão')
  await page.keyboard.press('Escape')
  await details.waitFor({ state: 'hidden' })
  assert.equal(
    await page
      .getByRole('button', { name: 'Detalhes da página', exact: true })
      .evaluate((element) => element === document.activeElement),
    true
  )
  assert.equal(await page.locator('.note-main').evaluate((element) => element.inert), false)
  await page.screenshot({
    path: join(root, 'artifacts/editor-mobile.png'),
    fullPage: true,
    animations: 'disabled'
  })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.keyboard.press('Alt+Shift+Digit1')
  await page.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()
  await page.keyboard.press('Alt+Shift+Digit3')
  await page.getByRole('heading', { name: 'Painel de aprendizagem', exact: true }).waitFor()
  assert.equal(
    scriptsLoaded.some((url) => /Dashboard-/.test(url)),
    true
  )
  assert.equal(
    scriptsLoaded.some((url) => /EditorPaneImpl-/.test(url)),
    true
  )
  assert.deepEqual(await readNavigation(), libraryNavigation)
  assert.equal(await page.locator('aside').count(), 1)
  await page.getByRole('button', { name: 'Registrar estudo', exact: true }).click()
  await page
    .locator('.dash-metric')
    .filter({ hasText: 'Horas realizadas registradas' })
    .getByText('0,5', { exact: true })
    .waitFor()
  await page.getByText('Definir meta do mês', { exact: true }).click()
  await page.getByRole('button', { name: 'Salvar meta', exact: true }).click()
  await page
    .locator('summary')
    .filter({ hasText: /^Adicionar registro$/ })
    .click()
  await page.getByLabel('Título do registro', { exact: true }).fill('Projeto registrado no teste')
  await page.getByRole('button', { name: 'Adicionar registro', exact: true }).click()
  await page.getByText('Ver todos os indicadores', { exact: true }).click()
  await page
    .locator('.dash-metric')
    .filter({ hasText: 'Projetos cadastrados' })
    .getByText('1', { exact: true })
    .waitFor()
  mkdirSync(join(root, 'artifacts'), { recursive: true })
  await page.locator('.dash-main').evaluate((element) => {
    element.scrollTop = 0
  })
  await page.screenshot({
    path: join(root, 'artifacts/dashboard-desktop.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Trocar tema', exact: true }).click()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({
    path: join(root, 'artifacts/dashboard-mobile.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.getByRole('button', { name: 'Abrir menu', exact: true }).click()
  await page.getByRole('button', { name: 'Fechar menu', exact: true }).click()
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.getByRole('button', { name: 'Biblioteca', exact: true }).click()
  await page.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Plano de ensino', exact: true }).click()
  await page.getByRole('heading', { name: 'Seu plano de ensino', exact: true }).waitFor()
  assert.deepEqual(await readNavigation(), libraryNavigation)
  assert.equal(await page.locator('aside').count(), 1)
  await page.screenshot({ path: join(root, 'artifacts/plan-overview-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({
    path: join(root, 'artifacts/plan-overview-mobile.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page
    .getByRole('navigation', { name: 'Árvore do currículo' })
    .getByRole('button', { name: 'Expandir Programação geral', exact: true })
    .click()
  await page
    .getByRole('navigation', { name: 'Árvore do currículo' })
    .getByRole('button', { name: 'Desenvolvimento de software', exact: true })
    .click()
  await page.getByRole('textbox', { name: 'Título do conteúdo', exact: true }).waitFor()
  assert.equal(
    await page.getByRole('textbox', { name: 'Título do conteúdo', exact: true }).inputValue(),
    'Desenvolvimento de software'
  )
  await page
    .getByRole('navigation', { name: 'Caminho do conteúdo' })
    .getByRole('button', { name: 'Plano de ensino', exact: true })
    .click()
  await page.getByRole('heading', { name: 'Seu plano de ensino' }).waitFor()
  await page.getByRole('button', { name: 'Importar e exportar', exact: true }).click()
  const importer = page.locator('.curriculum-importer')
  await importer.getByText('Abrir importador e exportações portáteis', { exact: true }).click()
  await importer.getByLabel('Arquivo CSV UTF-8', { exact: true }).setInputFiles({
    name: 'invalid.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([0xff, 0xfe, 0xfa])
  })
  await importer.getByRole('alert').filter({ hasText: 'não é UTF-8 válido' }).waitFor()
  const csvHeaders = [
    'ID',
    'Pilar',
    'Área',
    'Módulo',
    'Tópico / objetivo específico',
    'Nível do módulo',
    'Frequência',
    'Prioridade',
    'Carga sugerida (h)',
    'Status',
    'Domínio (0-100)',
    'Evidência de aprendizagem',
    'Recurso base',
    'Revisão prevista',
    'Observações'
  ]
  const csvRows = [
    [
      'CSV-BROWSER-1',
      'Docência',
      'Educação tecnológica',
      'Avaliação',
      'Planejar avaliação formativa',
      'Básico',
      'Semanal',
      'Alta',
      '1,5',
      'Estudando',
      '30',
      'Plano de aula',
      'https://example.com',
      '01/12/2027',
      'Texto com acentos: ação e revisão'
    ],
    [
      'CSV-BAD',
      'Docência',
      'Educação tecnológica',
      'Avaliação',
      'Linha inválida',
      'Básico',
      'Semanal',
      'Alta',
      '1',
      'Estudando',
      '200',
      '',
      '',
      '',
      ''
    ]
  ]
  const matrix =
    '\uFEFF' +
    [csvHeaders, ...csvRows]
      .map((row) => row.map((value) => '"' + value.replaceAll('"', '""') + '"').join(','))
      .join('\r\n')
  await importer.getByLabel('Arquivo CSV UTF-8', { exact: true }).setInputFiles({
    name: 'matriz.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(matrix, 'utf8')
  })
  await importer.getByRole('button', { name: 'Gerar prévia', exact: true }).click()
  await importer
    .getByRole('heading', { name: 'Prévia — confira antes de confirmar', exact: true })
    .waitFor()
  assert.equal(
    await importer.getByRole('button', { name: 'Confirmar importação', exact: true }).isDisabled(),
    true
  )
  await importer.getByRole('checkbox', { name: /Confirmo a regra de mapeamento/ }).check()
  await importer
    .getByRole('checkbox', { name: /Ignorar explicitamente as linhas inválidas/ })
    .check()
  await importer.getByRole('button', { name: 'Confirmar importação', exact: true }).click()
  await importer.getByRole('heading', { name: 'Relatório da importação', exact: true }).waitFor()
  let importedTopic = (await api('/curriculum/items')).items.find(
    (item) => item.title === 'Planejar avaliação formativa'
  )
  assert.ok(importedTopic)
  await importer.getByRole('button', { name: 'Gerar prévia', exact: true }).click()
  await importer.getByText('Sem mudanças', { exact: true }).waitFor()
  await api('/curriculum/items/' + importedTopic.id, 'PATCH', {
    title: 'Alteração local pelo estudante'
  })
  await importer.getByRole('button', { name: 'Gerar prévia', exact: true }).click()
  await importer.getByText('Alteração local / exclusão', { exact: true }).waitFor()
  await importer.getByRole('checkbox', { name: /Confirmo a regra de mapeamento/ }).check()
  await importer
    .getByRole('checkbox', { name: /Ignorar explicitamente as linhas inválidas/ })
    .check()
  await importer.getByRole('button', { name: 'Confirmar importação', exact: true }).click()
  await importer.getByRole('heading', { name: 'Relatório da importação', exact: true }).waitFor()
  assert.equal(
    (await api('/curriculum/items/' + importedTopic.id)).item.title,
    'Alteração local pelo estudante'
  )
  await importer.getByRole('button', { name: 'Gerar prévia', exact: true }).click()
  await importer
    .getByRole('checkbox', { name: /Autorizar explicitamente substituir campos locais/ })
    .check()
  await importer.getByRole('checkbox', { name: /Confirmo a regra de mapeamento/ }).check()
  await importer
    .getByRole('checkbox', { name: /Ignorar explicitamente as linhas inválidas/ })
    .check()
  await importer.getByRole('button', { name: 'Confirmar importação', exact: true }).click()
  await importer.getByRole('heading', { name: 'Relatório da importação', exact: true }).waitFor()
  assert.equal(
    (await api('/curriculum/items/' + importedTopic.id)).item.title,
    'Planejar avaliação formativa'
  )
  const [csvDownload] = await Promise.all([
    page.waitForEvent('download'),
    importer.getByRole('button', { name: 'Exportar currículo CSV', exact: true }).click()
  ])
  assert.equal(csvDownload.suggestedFilename(), 'curriculo.csv')
  await importer.getByText('Abrir importador e exportações portáteis', { exact: true }).click()

  const tree = page.getByRole('navigation', { name: 'Árvore do currículo' })
  for (const name of [
    'Programação geral',
    'Desenvolvimento de software',
    'TypeScript na prática',
    'Fundamentos',
    'Tipos e funções'
  ])
    await tree.getByRole('button', { name, exact: true }).click()
  await page.getByRole('heading', { name: 'Conteúdo da aula', exact: true }).waitFor()
  const editor = page.locator('.tiptap-body[contenteditable=true]')
  await editor.fill('Conteúdo salvo pela verificação de navegador.')
  await page.keyboard.press('Control+s')
  await page.getByRole('status').filter({ hasText: 'Tudo salvo' }).waitFor()
  await page
    .getByLabel('Nota existente', { exact: true })
    .selectOption({ label: 'Referência de TypeScript' })
  await page.getByRole('button', { name: 'Vincular', exact: true }).click()
  await page.getByRole('button', { name: 'Referência de TypeScript', exact: true }).waitFor()
  const artifacts = join(root, 'artifacts')
  mkdirSync(artifacts, { recursive: true })
  await page.locator('.curr-main').evaluate((element) => {
    element.scrollTop = 0
  })
  await page.screenshot({
    path: join(artifacts, 'curriculum-desktop.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await editor.fill('Alteração salva ao navegar para o tópico.')
  const lessonEndpoint = `${base}/api/curriculum/items/${lessonId}`
  await page.route(lessonEndpoint, (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Falha simulada ao salvar' })
        })
      : route.continue()
  )
  await tree.getByRole('button', { name: 'Criar uma função tipada', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'Falha simulada ao salvar' }).waitFor()
  assert.equal(await editor.innerText(), 'Alteração salva ao navegar para o tópico.')
  assert.equal(await page.getByLabel('Título do conteúdo').inputValue(), 'Tipos e funções')
  await page.unroute(lessonEndpoint)
  await tree.getByRole('button', { name: 'Criar uma função tipada', exact: true }).click()
  assert.equal(
    (await api(`/curriculum/items/${lessonId}`)).item.content.content[0].content[0].text,
    'Alteração salva ao navegar para o tópico.'
  )
  await page.getByLabel('Status', { exact: true }).selectOption('mastered')
  await page.getByRole('button', { name: 'Salvar alterações', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Tudo salvo' }).waitFor()
  await tree.getByRole('button', { name: 'TypeScript na prática', exact: true }).click()
  await page.getByText('100%', { exact: true }).first().waitFor()
  await page.getByRole('button', { name: 'Duplicar', exact: true }).click()
  await page.waitForFunction(() =>
    document.querySelector('[aria-label="Título do conteúdo"]')?.value?.includes('(cópia)')
  )
  await page.getByRole('button', { name: 'Mover', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Posição', { exact: true }).selectOption({ index: 1 })
  await page.getByRole('dialog').getByRole('button', { name: 'Mover', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.getByLabel('Buscar no currículo').fill('função tipada')
  await page.waitForFunction(
    () => document.querySelector('.sidebar-results')?.textContent === '2 resultados'
  )
  await page.getByLabel('Buscar no currículo').fill('')
  await page
    .getByRole('navigation', { name: 'Caminho do conteúdo' })
    .getByRole('button', { name: 'Plano de ensino', exact: true })
    .click()
  await page.getByRole('button', { name: 'Nova área', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Criar', exact: true }).click()
  assert.equal(
    await page
      .getByRole('dialog')
      .getByLabel('Título', { exact: true })
      .evaluate((element) => element.validity.valueMissing),
    true
  )
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab')
    assert.equal(
      await page
        .getByRole('dialog')
        .evaluate((element) => element.contains(document.activeElement)),
      true
    )
  }
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(
    await page
      .getByRole('button', { name: 'Nova área', exact: true })
      .evaluate((element) => element === document.activeElement),
    true
  )
  await page.getByRole('button', { name: 'Nova área', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByLabel('Título', { exact: true })
    .fill('Área criada pela interface')
  await page.getByRole('dialog').getByRole('button', { name: 'Criar', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Disciplina', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByLabel('Título', { exact: true })
    .fill('Disciplina criada pela interface')
  await page.getByRole('dialog').getByRole('button', { name: 'Criar', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Trocar tema', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Abrir menu', exact: true }).click()
  await page.screenshot({
    path: join(artifacts, 'curriculum-mobile-menu.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await tree.getByRole('button', { name: 'Tipos e funções', exact: true }).first().click()
  await page.getByRole('heading', { name: 'Conteúdo da aula', exact: true }).waitFor()
  await page.locator('.curr-main').evaluate((element) => {
    element.scrollTop = 0
  })
  await page.screenshot({
    path: join(artifacts, 'curriculum-mobile.png'),
    fullPage: true,
    animations: 'disabled'
  })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  const dimensions = await page.evaluate(() => ({
    height: innerHeight,
    documentHeight: document.documentElement.scrollHeight,
    shellHeight: document.querySelector('.curr-shell').getBoundingClientRect().height,
    mainHeight: document.querySelector('.curr-main').getBoundingClientRect().height
  }))
  assert.ok(dimensions.documentHeight <= dimensions.height + 1, JSON.stringify(dimensions))
  await page.setViewportSize({ width: 1440, height: 1000 })
  const exercises = page.locator('.exercises-module')
  await exercises.getByRole('button', { name: 'Nova questão', exact: true }).click()
  await exercises.getByLabel('Título', { exact: true }).fill('Questão pelo navegador')
  await exercises.getByLabel('Alternativas (uma por linha)', { exact: true }).fill('A\nB')
  await exercises
    .locator('.tiptap-body[contenteditable=true]')
    .first()
    .fill('Qual alternativa escolher?')
  await exercises.getByRole('button', { name: 'Salvar questão', exact: true }).click()
  await exercises.getByRole('heading', { name: 'Nova tentativa', exact: true }).waitFor()
  await exercises.getByRole('combobox', { name: /Minha alternativa/ }).selectOption('1')
  await exercises.getByRole('button', { name: 'Registrar tentativa', exact: true }).click()
  await exercises.getByText(/Incorreta \(objetiva\)/).waitFor()
  await exercises.getByRole('button', { name: 'Registrar correção manual', exact: true }).click()
  await exercises.getByRole('button', { name: 'Salvar correção', exact: true }).click()
  await exercises.getByRole('button', { name: 'Biblioteca de erros', exact: true }).click()
  await exercises.getByRole('heading', { name: 'Biblioteca de erros', exact: true }).waitFor()
  await page
    .getByRole('navigation', { name: 'Caminho do conteúdo' })
    .getByRole('button', { name: 'Plano de ensino', exact: true })
    .click()
  const learning = page.locator('.learning-module')
  await page.getByRole('button', { name: 'Avaliações e revisões', exact: true }).click()
  await learning.getByText('Criar avaliação / simulado', { exact: true }).click()
  await learning.getByLabel('Título', { exact: true }).fill('Simulado no navegador')
  await learning
    .getByRole('combobox', { name: /Disciplina, curso ou módulo/ })
    .selectOption(subjectId)
  await learning.getByLabel('Quantidade', { exact: true }).fill('1')
  await learning.getByRole('button', { name: 'Criar avaliação', exact: true }).click()
  await learning.getByRole('button', { name: 'Iniciar nova tentativa', exact: true }).click()
  await learning
    .getByRole('combobox', { name: 'Alternativa da avaliação', exact: true })
    .selectOption('0')
  await learning.getByRole('button', { name: 'Salvar resposta', exact: true }).click()
  await learning.getByText('Resposta salva', { exact: true }).waitFor()
  await learning.getByRole('button', { name: 'Encerrar tentativa', exact: true }).click()
  await learning.getByRole('heading', { name: /100.0%.*Meta atingida/ }).waitFor()
  await learning.getByRole('heading', { name: 'Explicação', exact: true }).waitFor()
  await page
    .getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('button', { name: 'Painel de aprendizagem', exact: true })
    .click()
  await page.getByRole('heading', { name: 'Painel de aprendizagem', exact: true }).waitFor()
  assert.deepEqual(await readNavigation(), libraryNavigation)
  await page.getByRole('button', { name: 'Biblioteca', exact: true }).click()
  await page.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Plano de ensino', exact: true }).waitFor()
  const savedTheme = await page.evaluate(() => localStorage.getItem('lm-study-theme'))
  await page.reload()
  await page.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), savedTheme)
  assert.deepEqual(errors, [])
  assert.doesNotMatch(
    logs,
    /Texto salvo após recuperar|Explique esse assunto|SEGREDO-DO-PROPRIETARIO/
  )
  console.log(
    'Navegador OK: IA OFF/local, consentimento, streaming, cancelamento, prévia/aplicação e regressão de biblioteca, currículo, exercícios, avaliações, temas e celular.'
  )
} catch (error) {
  const failedPage = browser?.contexts()[0]?.pages()[0]
  if (failedPage) {
    mkdirSync(join(root, 'artifacts'), { recursive: true })
    await failedPage.screenshot({
      path: join(root, 'artifacts/curriculum-failure.png'),
      fullPage: true
    })
    console.error((await failedPage.locator('main').innerText()).slice(0, 1800))
  }
  throw error
} finally {
  await browser?.close()
  aiFixture.closeAllConnections()
  await new Promise((resolve) => aiFixture.close(resolve))
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(
    resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
      directory.includes('lm-curriculum-browser-')
  )
  rmSync(directory, { recursive: true, force: true })
}
