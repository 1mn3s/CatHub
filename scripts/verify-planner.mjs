import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createServer } from 'node:net'
import Database from 'better-sqlite3'
import { migrate, migrations } from '../server/dist/persistence/migrations/index.js'

const directory = mkdtempSync(join(tmpdir(), 'catstudy-local-browser-'))
const db = new Database(join(directory, 'study-hub.sqlite'))
migrate(db, migrations.slice(0, 6))
db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(
  'existing-owner',
  'Meu perfil',
  'preserved-hash',
  'date'
)
db.prepare('INSERT INTO pages VALUES(?,?,?,?,?,?,?,?,?,?)').run(
  'existing-note',
  'existing-owner',
  null,
  'Nota preservada',
  JSON.stringify({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Conteúdo anterior' }] }]
  }),
  'Conteúdo anterior',
  '[]',
  0,
  new Date().toISOString(),
  new Date().toISOString()
)
db.close()
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: {
    ...process.env,
    CATSTUDY_MODE: 'PERSONAL_LOCAL',
    CATSTUDY_LOCAL_OWNER_ID: '',
    DATA_DIR: directory,
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_ORIGIN: base
  },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '',
  browser
server.stdout.on('data', (chunk) => {
  logs += chunk
})
server.stderr.on('data', (chunk) => {
  logs += chunk
})
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(logs)
    try {
      ready = (await fetch(base + '/api/health')).ok
    } catch {}
    if (ready) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.ok(ready)
  const status = await (await fetch(base + '/api/auth/status')).json()
  assert.equal(status.user.id, 'existing-owner')
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined
  })
  const errors = [],
    outside = []
  const request = async (path, method = 'GET', data) => {
    const response = await fetch(base + '/api' + path, {
      method,
      headers: { origin: base, 'content-type': 'application/json' },
      ...(data ? { body: JSON.stringify(data) } : {})
    })
    assert.ok(response.ok, await response.clone().text())
    return response.json()
  }
  const create = async (kind, title, parentId = null, extra = {}) =>
    (await request('/curriculum/items', 'POST', { kind, title, parentId, ...extra })).item
  const plan = await create('area', 'Plano de redes', null, {
    estimatedMinutes: 1200,
    tags: ['legado preservado']
  })
  const second = await create('area', 'Idiomas')
  const subject = await create('subject', 'Redes', plan.id)
  const course = await create('course', 'Fundamentos', subject.id)
  const module = await create('module', 'Protocolos', course.id)
  const lesson = await create('lesson', 'Modelo OSI', module.id, {
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Aula legada preservada' }] }]
    }
  })
  const topic = await create('topic', 'Camadas de rede', lesson.id, {
    estimatedMinutes: 60,
    status: 'mastered'
  })
  await request(`/curriculum/items/${lesson.id}/notes`, 'POST', { pageId: 'existing-note' })
  await request('/workspace/time/manual', 'POST', {
    requestId: 'planner-real-time',
    startedAt: '2024-03-01T10:00Z',
    endedAt: '2024-03-01T11:00Z',
    subjectId: subject.id,
    subjectTitle: 'Redes'
  })
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  await context.route('**/*', async (route) => {
    if (
      !route
        .request()
        .url()
        .startsWith(base + '/')
    ) {
      outside.push(route.request().url())
      await route.abort()
    } else await route.continue()
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base)
  await page.getByRole('button', { name: 'Estudos', exact: true }).click()
  await page.getByRole('tab', { name: 'Planejamento & Trilhas', exact: true }).click()
  await page.getByRole('heading', { name: 'Meu planejamento' }).waitFor()
  const planner = page.getByRole('region', { name: 'Study Planner', exact: true })
  const card = page.locator(`[data-plan-id="${plan.id}"]`)
  await card.waitFor()
  await page.waitForFunction(
    () =>
      !document
        .querySelector('[aria-label="Study Planner"]')
        ?.getAttribute('aria-busy')
        ?.includes('true')
  )
  assert.equal((await planner.getByText('1 h', { exact: false }).count()) > 0, true)
  assert.equal(await page.getByLabel(/Tags, separadas/).count(), 0)
  await card.dragTo(planner.getByRole('region', { name: 'Coluna Estudando', exact: true }))
  await page.waitForFunction(
    async (id) =>
      (await fetch('/api/workspace/planner').then((r) => r.json())).cards[id]?.status ===
      'studying',
    plan.id
  )
  assert.equal((await request(`/curriculum/items/${topic.id}`)).item.status, 'mastered')
  await planner.getByLabel(`Status de ${second.title}`).selectOption('studying')
  await page.waitForFunction(
    async (id) =>
      (await fetch('/api/workspace/planner').then((r) => r.json())).cards[id]?.status ===
      'studying',
    second.id
  )
  await planner.getByLabel(`Subir ${second.title}`, { exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(
    async (ids) => {
      const cards = (await fetch('/api/workspace/planner').then((r) => r.json())).cards
      return cards[ids[0]]?.order < cards[ids[1]]?.order
    },
    [second.id, plan.id]
  )
  await planner.getByLabel('Visualização do planejamento').selectOption('list')
  await planner.getByLabel(`Prioridade de ${plan.title}`).selectOption('high')
  await page.waitForFunction(
    async (id) =>
      (await fetch('/api/curriculum/items/' + id).then((r) => r.json())).item.priority === 'high',
    plan.id
  )
  await planner.getByLabel('Filtrar prioridade do planejamento').selectOption('high')
  assert.equal(await planner.locator('tbody tr').count(), 1)
  await planner.getByLabel('Filtrar prioridade do planejamento').selectOption('')
  await planner.getByLabel(`Status de ${plan.title}`).selectOption('completed')
  await page.waitForFunction(
    async (id) =>
      (await fetch('/api/workspace/planner').then((r) => r.json())).cards[id]?.status ===
      'completed',
    plan.id
  )
  await page.getByRole('button', { name: 'Configurar planejamento', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Configurar planejamento', exact: true })
  await settings.getByLabel('Nome da coluna Planejado').fill('Próximos estudos')
  await settings.getByLabel('Mover coluna Concluído para cima').click()
  await settings.getByRole('button', { name: 'Salvar organização' }).click()
  await settings.waitFor({ state: 'hidden' })
  await page.screenshot({ animations: 'disabled', path: 'artifacts/planner-list-1920-light.png' })
  await page.reload()
  await page.getByRole('button', { name: 'Estudos', exact: true }).click()
  await page.getByRole('tab', { name: 'Planejamento & Trilhas', exact: true }).click()
  await planner.getByLabel('Visualização do planejamento').waitFor()
  assert.equal(await planner.getByLabel('Visualização do planejamento').inputValue(), 'list')
  await planner.getByLabel(`Status de ${plan.title}`).waitFor()
  await page.waitForFunction(
    (id) => document.querySelector(`[data-plan-id="${id}"] select`)?.value === 'completed',
    plan.id
  )
  await planner.getByLabel('Pesquisar planejamentos').fill('Camadas de rede')
  await page.waitForFunction(
    () => document.querySelector('.sidebar-results')?.textContent === '1 resultados'
  )
  assert.equal(await planner.locator('tbody tr').count(), 1)
  await planner.getByLabel('Pesquisar planejamentos').fill('')
  await page.waitForFunction(
    () => !document.querySelector('.sidebar-results')?.textContent?.includes('resultados')
  )
  await planner.getByRole('button', { name: 'Novo planejamento', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Novo planejamento' })
  assert.equal(await dialog.locator('input:visible').count(), 1)
  await dialog.getByLabel('Título', { exact: true }).fill('Meu estudo pessoal')
  await dialog.getByRole('button', { name: 'Criar', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByLabel('Título do conteúdo').waitFor()
  assert.equal(await page.locator('.curr-options').first().getAttribute('open'), null)
  assert.equal(
    (await request(`/curriculum/items/${lesson.id}`)).item.content.content[0].content[0].text,
    'Aula legada preservada'
  )
  assert.equal(
    (await request(`/curriculum/items/${lesson.id}`)).item.linkedNotes[0].id,
    'existing-note'
  )
  const exported = await request('/backup')
  assert.ok(JSON.stringify(exported).includes('legado preservado'))
  const presentationBackup = await request('/workspace/backup')
  assert.ok(presentationBackup.files['planning/presentation.json'].includes('Próximos estudos'))
  const tree = page.getByRole('navigation', { name: 'Árvore do currículo' })
  for (const item of [plan, subject, course, module]) {
    const expand = tree.getByRole('button', { name: `Expandir ${item.title}`, exact: true })
    if (await expand.count()) await expand.click()
  }
  await tree.getByRole('button', { name: lesson.title, exact: true }).click()
  await page.getByRole('tab', { name: 'Aula e anotações', exact: true }).waitFor()
  assert.equal(await page.locator('.exercises-module:visible').count(), 0)
  const lessonEditor = page.locator('.curr-lesson-editor .tiptap-body')
  await lessonEditor.fill('Aula salva antes de trocar de seção')
  await page.getByRole('tab', { name: 'Exercícios deste conteúdo', exact: true }).click()
  await page.locator('.curr-lesson-editor').waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.curr-main [role="tabpanel"]:visible').count(), 1)
  assert.equal(
    (await request(`/curriculum/items/${lesson.id}`)).item.content.content[0].content[0].text,
    'Aula salva antes de trocar de seção'
  )
  const exercises = page.locator('.exercises-module')
  await exercises.getByRole('button', { name: 'Nova questão', exact: true }).click()
  await exercises.getByLabel('Título', { exact: true }).fill('Rascunho preservado entre abas')
  await page.getByRole('tab', { name: 'Aula e anotações', exact: true }).click()
  await exercises.waitFor({ state: 'hidden' })
  await page.getByRole('tab', { name: 'Exercícios deste conteúdo', exact: true }).click()
  await exercises.getByLabel('Título', { exact: true }).waitFor()
  assert.equal(
    await exercises.getByLabel('Título', { exact: true }).inputValue(),
    'Rascunho preservado entre abas'
  )
  await page.getByRole('tab', { name: 'Conteúdos (1)', exact: true }).click()
  await exercises.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.curr-lesson-editor').isVisible(), false)
  await page.screenshot({ animations: 'disabled', path: 'artifacts/planner-detail-sections.png' })
  await page.getByRole('tab', { name: 'Exercícios deste conteúdo', exact: true }).click()
  await exercises.waitFor()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Excluir conteúdo', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('[aria-label="Título do conteúdo"]')?.value === 'Protocolos')
  assert.equal(await page.getByRole('tab', { name: 'Visão geral', exact: true }).getAttribute('aria-selected'), 'true')
  assert.equal(await page.locator('.curr-main [role="tabpanel"]:visible').count(), 1)
  assert.equal((await request('/pages/existing-note')).page.title, 'Nota preservada')
  await page
    .getByRole('navigation', { name: 'Caminho do conteúdo' })
    .getByRole('button', { name: 'Planejamento de estudos', exact: true })
    .click()
  await planner.getByLabel('Visualização do planejamento').selectOption('board')
  await planner.getByRole('region', { name: 'Coluna Próximos estudos', exact: true }).waitFor()
  for (const viewport of [
    { width: 1366, height: 580 },
    { width: 1366, height: 768 },
    { width: 2560, height: 1440 },
    { width: 3840, height: 2160 },
    { width: 390, height: 844 }
  ]) {
    await page.setViewportSize(viewport)
    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth)
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1),
      true
    )
    assert.equal(
      await page
        .locator('.curr-main')
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
      true
    )
    await page.screenshot({
      animations: 'disabled',
      path: `artifacts/planner-board-${viewport.width}-light.png`
    })
  }
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.getByRole('button', { name: 'Trocar tema', exact: true }).click()
  await page.screenshot({ animations: 'disabled', path: 'artifacts/planner-board-1920-dark.png' })
  assert.equal((await request('/workspace/learning')).runtime, null)
  assert.equal((await request('/ai/settings')).settings.mode, 'OFF')
  assert.deepEqual(errors, [])
  assert.deepEqual(outside, [])
  console.log(
    'Study Planner OK: creation with title, board/list, drag/reorder, independent status, priority/search, persistent columns/view, preserved content/links/tags/backups, five resolutions, keyboard alternatives and AI OFF/offline.'
  )
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) {
    await page.screenshot({ animations: 'disabled', path: 'artifacts/planner-failure.png' })
    console.error((await page.locator('main').innerText()).slice(0, 2500))
  }
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-local-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
