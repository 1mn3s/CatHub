import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep, dirname, basename } from 'node:path'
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
  const area = (
    await request('/curriculum/items', 'POST', {
      kind: 'area',
      title: 'Area real de teste',
      parentId: null
    })
  ).item
  const subject = (
    await request('/curriculum/items', 'POST', {
      kind: 'subject',
      title: 'Redes de teste',
      parentId: area.id
    })
  ).item
  const initial = await request('/workspace/learning')
  assert.equal(initial.runtime, null)
  assert.deepEqual(initial.sessions, [])
  assert.equal(initial.preferences.trackEditing, false)
  await request('/workspace/learning/preferences', 'PUT', {
    ...initial.preferences,
    timezone: 'UTC'
  })
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    timezoneId: 'UTC'
  })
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
  page.setDefaultTimeout(12000)
  page.on('pageerror', (error) => errors.push(error.message))
  mkdirSync('artifacts', { recursive: true })
  await page.goto(base)
  await page.locator('.home-content-grid').waitFor()
  assert.equal(await page.locator('.stat-grid').count(), 0)
  assert.equal(await page.locator('#app-sidebar .brand-logo').evaluate((image) => image.complete && image.naturalWidth > 0), true)
  await page.getByRole('button', { name: 'Nova pasta', exact: true }).click()
  const folderDialog = page.getByRole('dialog', { name: 'Nova pasta', exact: true })
  await folderDialog.getByLabel('Nome', { exact: true }).fill('Ciencia')
  await folderDialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await folderDialog.waitFor({ state: 'hidden' })
  await page.locator('.knowledge-entry').filter({ hasText: 'Ciencia' }).waitFor()
  let pages = (await request('/pages')).pages
  const folder = pages.find((entry) => entry.title === 'Ciencia')
  assert.equal((await request('/workspace/library'))[folder.id].kind, 'folder')
  await page.getByRole('button', { name: 'Op\u00e7\u00f5es de Ciencia', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Renomear ou escolher \u00edcone' }).click()
  const iconDialog = page.getByRole('dialog', { name: 'Personalizar documento', exact: true })
  await iconDialog.getByRole('combobox').selectOption('brain')
  await iconDialog.getByRole('button', { name: 'Salvar', exact: true }).click()
  await iconDialog.waitFor({ state: 'hidden' })
  assert.equal((await request('/workspace/library'))[folder.id].icon, 'brain')
  await page.getByRole('button', { name: 'Favoritar Nota preservada', exact: true }).click()
  await page.getByRole('button', { name: 'Desfavoritar Nota preservada', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Ver como lista', exact: true }).click()
  await page.getByLabel('Ordenar biblioteca').selectOption('name')
  await page.reload()
  await page.locator('.knowledge-entries.list').waitFor()
  assert.equal(await page.getByLabel('Ordenar biblioteca').inputValue(), 'name')
  const transfer = await page.evaluateHandle(() => new DataTransfer())
  await page
    .locator('.knowledge-entry')
    .filter({ hasText: 'Nota preservada' })
    .dispatchEvent('dragstart', { dataTransfer: transfer })
  await page
    .locator('.knowledge-entry')
    .filter({ hasText: 'Ciencia' })
    .dispatchEvent('drop', { dataTransfer: transfer })
  await page.waitForFunction(
    async (id) =>
      (await fetch('/api/pages').then((r) => r.json())).pages.find((p) => p.id === 'existing-note')
        ?.parentId === id,
    folder.id
  )
  await page.getByLabel('Filtrar biblioteca').selectOption('favorites')
  await page.locator('.knowledge-entry').filter({ hasText: 'Nota preservada' }).waitFor()
  await page.getByLabel('Filtrar biblioteca').selectOption('all')
  await page.locator('input[type=file][aria-label="Arquivos para a biblioteca"]').setInputFiles([
    {
      name: 'Caderno.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Material importado sem internet')
    },
    {
      name: 'Referencia.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\nfixture-local')
    }
  ])
  await page.locator('.knowledge-entry').filter({ hasText: 'Caderno' }).waitFor()
  await page.locator('.knowledge-entry').filter({ hasText: 'Referencia.pdf' }).waitFor()
  await page.screenshot({
    animations: 'disabled',
    path: 'artifacts/knowledge-library-1920-light.png'
  })
  await page
    .locator('.knowledge-entry')
    .filter({ hasText: 'Referencia.pdf' })
    .locator('.knowledge-open')
    .click()
  await page.locator('.tiptap-body a').waitFor()
  const [attachment] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.tiptap-body a').click()
  ])
  assert.equal(attachment.suggestedFilename(), 'Referencia.pdf')
  assert.equal(readFileSync(await attachment.path(), 'utf8'), '%PDF-1.4\nfixture-local')
  await page.getByRole('button', { name: 'Estudos', exact: true }).click()
    await page.getByRole('tab', { name: 'Painel & Metas', exact: true }).click()
  await page.locator('[data-widget="summary"]').waitFor()
  assert.equal(await page.locator('[data-widget="timer"]').isVisible(), false)
  assert.equal(await page.locator('[data-widget="heatmap"]').isVisible(), false)
  await page.getByRole('tab', { name: 'Vis\u00e3o geral', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await page.locator('[data-widget="timer"]').waitFor()
  assert.equal(await page.locator('[data-widget="summary"]').isVisible(), false)
  assert.equal((await request('/workspace/learning')).runtime, null)
  assert.deepEqual((await request('/workspace/learning')).sessions, [])
  const timer = page.locator('[data-widget="timer"]')
  await timer.getByRole('button', { name: 'Registrar sess\u00e3o manual', exact: true }).click()
  const manual = page.getByRole('dialog', { name: 'Registrar sess\u00e3o manual', exact: true })
  await manual.getByLabel('Disciplina da sess\u00e3o', { exact: true }).selectOption(subject.id)
  await manual.getByLabel('Documento da sess\u00e3o', { exact: true }).selectOption('existing-note')
  await manual.getByLabel('In\u00edcio do intervalo 1').fill('2024-02-29T23:30:00.123')
  await manual.getByLabel('Fim do intervalo 1').fill('2024-03-01T01:30:00.123')
  await manual.getByRole('button', { name: 'Salvar sess\u00e3o', exact: true }).click()
  await manual.waitFor({ state: 'hidden' })
  await request('/workspace/time/manual', 'POST', {
    requestId: 'other-subject',
    startedAt: '2024-03-01T10:00Z',
    endedAt: '2024-03-01T10:50Z',
    subjectTitle: 'Sem disciplina'
  })
  await page.getByRole('button', { name: 'Atualizar dashboard' }).click()
  await page.getByRole('tab', { name: 'Hist\u00f3rico e gr\u00e1ficos', exact: true }).click()
  const heat = page.locator('[data-widget="heatmap"]')
  await heat.getByLabel('Ano', { exact: true }).selectOption('2024')
  await page.waitForFunction(
    () => document.querySelectorAll('.heatmap-grid [data-date]').length === 366
  )
  await heat.getByLabel('Filtrar por disciplina').selectOption(subject.id)
  await page.waitForFunction(
    () => document.querySelector('[data-date="2024-03-01"]')?.getAttribute('data-level') === '2'
  )
  await page.locator('[data-date="2024-03-01"]').click()
  await heat.getByText('90 min efetivos', { exact: false }).waitFor()
  await heat.getByRole('button', { name: 'Corrigir sess\u00e3o' }).click()
  const correction = page.getByRole('dialog', { name: 'Corrigir sess\u00e3o', exact: true })
  await correction.getByRole('button', { name: 'Salvar sess\u00e3o', exact: true }).click()
  await correction.waitFor({ state: 'hidden' })
  const corrected = (await request('/workspace/learning')).sessions.find(
    (session) => session.subjectId === subject.id
  )
  assert.equal(corrected.durationMs, 7200000)
  assert.equal(new Date(corrected.startedAt).getUTCMilliseconds(), 123)
  await heat.getByLabel('Filtrar por disciplina').selectOption('')
  await page.waitForFunction(
    () => document.querySelector('[data-date="2024-03-01"]')?.getAttribute('data-level') === '3'
  )
  await heat.getByLabel('Per\u00edodo', { exact: true }).selectOption('month')
  assert.equal(await heat.locator('[role=gridcell]').count(), 31)
  await heat.getByLabel('Per\u00edodo', { exact: true }).selectOption('year')
  await heat.screenshot({ animations: 'disabled', path: 'artifacts/learning-heatmap-leap.png' })
  await page.getByRole('button', { name: 'Personalizar widgets', exact: true }).click()
  await page.getByLabel('Largura de Seu ritmo', { exact: true }).selectOption('full')
  await page.waitForFunction(() =>
    document.querySelector('[data-widget="summary"]')?.classList.contains('width-full')
  )
  await page
    .locator('.widget-visibility')
    .getByLabel('Documentos recentes', { exact: true })
    .uncheck()
  await page.locator('[data-widget="recent"]').waitFor({ state: 'hidden' })
  const tasks = page.locator('[data-widget="tasks"]')
  await tasks.getByLabel('Pr\u00f3xima tarefa').fill('Revisar o documento de redes')
  await tasks.getByRole('button', { name: 'Adicionar tarefa' }).click()
  await tasks.getByRole('checkbox', { name: 'Revisar o documento de redes' }).check()
  await page.getByRole('button', { name: 'Personalizar widgets', exact: true }).click()
  await timer.getByRole('button', { name: 'Iniciar sess\u00e3o', exact: true }).click()
  await timer.getByRole('button', { name: 'Pausar sess\u00e3o', exact: true }).waitFor()
  const activeBeforeNavigation = (await request('/workspace/learning')).runtime
  await page.getByRole('tab', { name: 'Vis\u00e3o geral', exact: true }).click()
  assert.equal(await timer.isVisible(), false)
  assert.equal((await request('/workspace/learning')).runtime.id, activeBeforeNavigation.id)
  assert.equal((await request('/workspace/learning')).runtime.status, 'running')
  await page.getByRole('tab', { name: 'Estudar', exact: true }).click()
  await timer.getByRole('button', { name: 'Pausar sess\u00e3o', exact: true }).click()
  await timer.getByRole('button', { name: 'Retomar sess\u00e3o', exact: true }).waitFor()
  const paused = await request('/workspace/learning')
  await request('/workspace/time/heartbeat', 'POST', {
    sessionId: paused.runtime.id,
    clientToken: paused.runtime.clientToken
  })
  assert.equal((await request('/workspace/learning')).runtime.durationMs, paused.runtime.durationMs)
  const rejected = await fetch(base + '/api/workspace/time/start', {
    method: 'POST',
    headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ requestId: 'parallel-client', clientToken: 'client-b', source: 'timer' })
  })
  assert.equal(rejected.status, 409)
  await timer.getByRole('button', { name: 'Finalizar sess\u00e3o', exact: true }).click()
  await timer.getByRole('button', { name: 'Iniciar sess\u00e3o', exact: true }).waitFor()
  await page.reload()
  await page.waitForFunction(
    () =>
      !!document.querySelector('.hybrid-main') || !!document.querySelector('.home-content-grid')
  )
  if (await page.locator('.home-content-grid').isVisible()) {
    await page.getByRole('button', { name: 'Estudos', exact: true }).click()
    await page.getByRole('tab', { name: 'Painel & Metas', exact: true }).click()
  }
  await page.getByRole('tab', { name: 'Estudar', exact: true }).waitFor()
  assert.equal(
    await page.getByRole('tab', { name: 'Estudar', exact: true }).getAttribute('aria-selected'),
    'true'
  )
  await page.getByRole('tab', { name: 'Vis\u00e3o geral', exact: true }).click()
  await page.locator('[data-widget="summary"].width-full').waitFor()
  assert.equal(await page.locator('[data-widget="recent"]').count(), 0)
  const persisted = await request('/workspace/learning')
  assert.equal(persisted.tasks[0].completed, true)
  assert.equal(persisted.sessions.length, 3)
  await page.getByRole('tab', { name: 'Vis\u00e3o geral', exact: true }).click()
  assert.equal(await page.locator('[data-widget="timer"]').isVisible(), false)
  await page.screenshot({
    animations: 'disabled',
    path: 'artifacts/learning-hybrid-1920-light.png'
  })
  for (const viewport of [
    { width: 2560, height: 1440 },
    { width: 3840, height: 2160 },
    { width: 1366, height: 768 },
    { width: 390, height: 844 }
  ]) {
    await page.setViewportSize(viewport)
    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth)
    assert.equal(
      await page.locator('.hybrid-main').evaluate((el) => el.scrollWidth <= el.clientWidth),
      true
    )
    await page.screenshot({
      animations: 'disabled',
      path: `artifacts/learning-hybrid-${viewport.width}.png`
    })
  }
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.getByRole('button', { name: 'Trocar tema', exact: true }).click()
  await page.screenshot({ animations: 'disabled', path: 'artifacts/learning-hybrid-1920-dark.png' })
  await page.getByRole('button', { name: 'Configura\u00e7\u00f5es', exact: true }).click()
  const preferences = page.getByRole('dialog', {
    name: 'Configura\u00e7\u00f5es e dados',
    exact: true
  })
  await preferences.locator('.usm-nav').getByRole('button', { name: 'Estudo & Timer', exact: true }).click()
  await preferences.getByRole('checkbox', { name: /Registrar tempo ao editar/ }).check()
  await preferences.getByRole('button', { name: 'Salvar prefer\u00eancias de estudo' }).click()
  await preferences.getByText('Prefer\u00eancias de estudo salvas com sucesso.').waitFor()
  await page.keyboard.press('Escape')
  await preferences.waitFor({ state: 'hidden' })
  assert.equal((await request('/workspace/learning')).runtime, null)
  await page.getByRole('button', { name: 'Biblioteca', exact: true }).click()
  await page.locator('.recent-item').filter({ hasText: 'Nota preservada' }).click()
  const editor = page.getByRole('textbox', { name: 'Conte\u00fado do editor' })
  await editor.waitFor()
  assert.equal((await request('/workspace/learning')).runtime, null)
  await editor.fill('Edicao real acompanhada somente com opt-in')
  await page.waitForFunction(
    async () =>
      (await fetch('/api/workspace/learning').then((r) => r.json())).runtime?.source === 'editor'
  )
  await page.keyboard.press('Control+s')
  await page.getByText('Salvo', { exact: true }).waitFor()
  assert.deepEqual(outside, [])
  assert.deepEqual(errors, [])
  assert.equal((await request('/ai/settings')).settings.mode, 'OFF')
  await context.close()
  const stopped = once(server, 'exit')
  server.kill()
  await stopped
  const backupOutput = execFileSync(process.execPath, ['scripts/backup-local.mjs'], {
    encoding: 'utf8',
    env: { ...process.env, DATA_DIR: directory }
  })
  const backupPath = backupOutput.match(/Verified backup: (.+) \(/)?.[1]
  assert.ok(
    backupPath &&
      dirname(resolve(backupPath)) === process.cwd() &&
      basename(backupPath).startsWith('data-backup-')
  )
  try {
    const manifest = JSON.parse(readFileSync(join(backupPath, 'manifest.json'), 'utf8'))
    const journal = manifest.localWorkspace.find((entry) => entry.path.includes('2024.jsonl'))
    assert.ok(journal)
    assert.ok(readFileSync(join(backupPath, '.cathub', journal.path), 'utf8').includes('7200000'))
  } finally {
    rmSync(backupPath, { recursive: true, force: true })
  }
  console.log(
    'Hybrid OK: dynamic library/folders/icons, import/download, drag/drop, favorites, real sessions, leap heatmap and filters, layouts/tasks, concurrency, opt-in editing, offline and responsive themes.'
  )
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) {
    await page.screenshot({
      animations: 'disabled',
      path: 'artifacts/hybrid-failure.png',
      fullPage: true
    })
    console.error((await page.locator('main').innerText()).slice(0, 3000))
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
