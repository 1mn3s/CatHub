import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

const directory = mkdtempSync(join(tmpdir(), 'catstudy-dashboard-browser-'))
const reserve = createServer().listen(0, '127.0.0.1')
await once(reserve, 'listening')
const port = reserve.address().port
await new Promise((resolve) => reserve.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: {
    ...process.env,
    DATA_DIR: directory,
    CATSTUDY_MODE: 'PERSONAL_LOCAL',
    CATSTUDY_LOCAL_OWNER_ID: '',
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
async function api(path, method = 'GET', data) {
  const response = await fetch(base + '/api' + path, {
    method,
    headers: { origin: base, 'content-type': 'application/json' },
    ...(data ? { body: JSON.stringify(data) } : {})
  })
  assert.ok(response.ok, await response.clone().text())
  return response.json()
}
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
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage(),
    errors = []
  let statsRequests = 0
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (request.url().endsWith('/api/dashboard/stats')) statsRequests++
  })
  await page.goto(base)
  await page.getByRole('button', { name: 'Painel de aprendizagem', exact: true }).click()
  await page.locator('.dash-metrics > article').first().waitFor()
  assert.equal(await page.locator('.dash-metric:visible').count(), 6)
  const donut = page.locator('.dash-surface').filter({
    has: page.getByRole('heading', { name: 'Tempo registrado por disciplina', exact: true })
  })
  await donut.getByText('Nenhuma hora registrada por disciplina.', { exact: true }).waitFor()
  assert.equal(
    await page
      .locator('.dash-metric')
      .filter({ hasText: 'Acertos entre avaliadas' })
      .locator('strong')
      .innerText(),
    '—'
  )
  await donut.locator('summary').focus()
  await page.keyboard.press('Enter')
  assert.equal(await donut.getByRole('table').isVisible(), true)
  assert.equal(await donut.locator('tbody tr').count(), 0)
  mkdirSync('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/dashboard-v3-empty.png' })

  const areas = (await api('/curriculum/items')).items
  for (let i = 1; i <= 8; i++) {
    const created = await api('/curriculum/items', 'POST', {
      kind: 'subject',
      parentId: areas[0].id,
      title: i === 1 ? 'DisciplinaComNomeLongoSemEspaços'.repeat(4) : `Disciplina ${i}`
    })
    await api('/dashboard/sessions', 'POST', {
      contextId: created.item.id,
      minutes: i * 60,
      note: '',
      studiedAt: new Date(Date.now() - 1000).toISOString()
    })
  }
  await api('/dashboard/sessions', 'POST', {
    contextId: null,
    minutes: 30,
    note: '',
    studiedAt: new Date(Date.now() - 1000).toISOString()
  })
  for (const kind of ['project', 'project', 'certification'])
    await api('/dashboard/records', 'POST', {
      kind,
      title: 'Registro de teste',
      status: 'planned',
      source: ''
    })
  const actual = await api('/dashboard/stats')
  assert.equal(actual.counts.performedHours, 36.5)
  assert.equal(
    actual.distribution.reduce((sum, row) => sum + row.hours, 0),
    actual.counts.performedHours
  )
  await page.getByRole('button', { name: 'Atualizar dashboard' }).click()
  await page
    .locator('.dash-metric')
    .filter({ hasText: 'Horas realizadas registradas' })
    .getByText('36,5', { exact: true })
    .waitFor()
  const summaryKeys = [
    'performedHours',
    'mastered',
    'accuracy',
    'reviewsPending',
    'courses',
    'topics'
  ]
  const detailValues = [
    actual.counts.subjects,
    actual.counts.modules,
    actual.counts.studying,
    actual.counts.pending,
    actual.counts.plannedHours,
    actual.counts.answered,
    actual.counts.incorrectQuestions,
    actual.counts.reviewsOverdue,
    2,
    1
  ]
  const format = (value) =>
    value === null ? '—' : value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
  assert.deepEqual(
    await page.locator('.dash-main > .dash-metrics strong').allTextContents(),
    summaryKeys.map((key) => format(actual.counts[key]))
  )
  const before = statsRequests
  const summary = page.getByText('Ver todos os indicadores', { exact: true })
  await summary.focus()
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('.dash-metric:visible').count(), 16)
  assert.deepEqual(
    await page.locator('.dash-metrics-detail strong').allTextContents(),
    detailValues.map(format)
  )
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('.dash-metric:visible').count(), 6)
  assert.equal(statsRequests, before)
  assert.equal(await donut.locator('.dash-donut-legend li').count(), 7)
  assert.equal(await donut.getByText('Outros', { exact: true }).count(), 1)
  assert.match(await donut.locator('.dash-donut-center strong').innerText(), /36,5 h/)
  const percentageSum = (await donut.locator('.dash-donut-legend strong').allTextContents()).reduce(
    (sum, value) => sum + Number(value.replace('%', '').replace(',', '.')),
    0
  )
  assert.ok(Math.abs(percentageSum - 100) <= 0.4)
  if (!(await donut.locator('details').evaluate((element) => element.open)))
    await donut.locator('summary').click()
  assert.equal(await donut.locator('tbody tr').count(), actual.distribution.length)
  const tableHours = await donut.locator('tbody td').allTextContents()
  assert.deepEqual(
    tableHours,
    actual.distribution.map((row) =>
      row.hours.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
    )
  )
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 }
  ]) {
    await page.setViewportSize(viewport)
    for (const theme of ['light', 'dark']) {
      if ((await page.evaluate(() => document.documentElement.dataset.theme || 'light')) !== theme)
        await page.getByRole('button', { name: 'Trocar tema' }).click()
      await donut.scrollIntoViewIfNeeded()
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true
      )
      assert.equal(
        await page
          .locator('.dash-main')
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
        true
      )
      assert.doesNotMatch(await page.locator('.dash-main').innerText(), /NaN|Infinity|undefined/)
      assert.equal(await page.locator('aside').count(), 1)
      if (viewport.width === 1440)
        assert.equal(Math.round((await page.locator('aside').boundingBox()).width), 274)
      await page.screenshot({ path: `artifacts/dashboard-v3-${viewport.width}-${theme}.png` })
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'Dashboard V3 browser OK: real SQLite totals, 6+10 indicators, keyboard disclosure, empty state, donut grouping/full table, themes, desktop/mobile, no overflow.'
  )
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) {
    mkdirSync('artifacts', { recursive: true })
    await page.screenshot({ path: 'artifacts/dashboard-v3-failure.png' })
  }
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-dashboard-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
