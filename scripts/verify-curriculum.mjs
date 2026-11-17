import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const directory = mkdtempSync(join(tmpdir(), 'lm-curriculum-browser-'))
const socket = createServer()
socket.listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve, reject) => socket.close((error) => (error ? reject(error) : resolve())))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  cwd: root,
  env: {
    ...process.env,
    DATA_DIR: directory,
    PORT: String(port),
    HOST: '127.0.0.1',
    PUBLIC_ORIGIN: base,
    COOKIE_SECURE: 'false'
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
  await api('/pages', 'POST', { title: 'Referência de TypeScript' })
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {})
  })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (response) => {
    if (response.status() >= 500) errors.push(`${response.status()} ${response.url()}`)
  })
  await page.goto(base)
  await page.getByLabel('Nome de usuário').fill('preview')
  await page.getByLabel('Senha', { exact: true }).fill('preview-local-only-123')
  await page.getByRole('button', { name: 'Entrar no LM Study' }).click()
  await page.getByRole('heading', { name: 'Sua biblioteca', exact: true }).waitFor()
  const readNavigation = () =>
    page.locator('.app-navigation button').evaluateAll((buttons) =>
      buttons.map((button) => ({
        label: button.textContent.trim(),
        y: Math.round(button.getBoundingClientRect().y),
        width: Math.round(button.getBoundingClientRect().width)
      }))
    )
  const libraryNavigation = await readNavigation()
  assert.deepEqual(
    libraryNavigation.map(({ label }) => label),
    ['Biblioteca', 'Plano de ensino', 'Painel de aprendizagem']
  )
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light')
  mkdirSync(join(root, 'artifacts'), { recursive: true })
  await page.screenshot({ path: join(root, 'artifacts/library-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({
    path: join(root, 'artifacts/library-mobile.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.getByRole('button', { name: 'Painel de aprendizagem', exact: true }).click()
  await page.getByRole('heading', { name: 'Painel de aprendizagem', exact: true }).waitFor()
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
  await page.getByRole('button', { name: 'Salvar alterações', exact: true }).click()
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
  assert.deepEqual(errors, [])
  console.log(
    'Navegador OK: dashboard, CSV UTF-8, prévia/conflitos/exportação, currículo, exercícios, avaliações, temas e celular.'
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
