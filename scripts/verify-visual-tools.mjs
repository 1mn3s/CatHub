import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const directory = mkdtempSync(join(tmpdir(), 'cathub-visual-tools-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'), CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base },
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '', browser, page
server.stdout.on('data', chunk => { logs += chunk })
server.stderr.on('data', chunk => { logs += chunk })
const request = async (path, method = 'GET', body) => {
  const response = await fetch(base + '/api' + path, { method, headers: { origin: base, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  assert.ok(response.ok, `${method} ${path}: ${response.status}`)
  return response.json()
}
let id
const stored = async view => {
  const { page } = await request('/pages/' + id)
  const block = page.content.content.find(n => n.type === 'codeBlock' && n.attrs?.language === view)
  const source = block?.content?.map(n => n.text || '').join('') || ''
  return view === 'mermaid' ? source : source ? JSON.parse(source) : null
}
const saved = async (view, predicate) => {
  for (let attempt = 0; attempt < 100; attempt++) {
    const data = await stored(view)
    if (data && predicate(data)) return data
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw Error(`Changes not persisted: ${view}`)
}
const view = async type => {
  await page.getByLabel('Tipo do documento', { exact: true }).selectOption(type)
  await page.locator('.studio-tool-actions').waitFor()
}
const screenshot = async name => {
  mkdirSync('artifacts/visual-tools', { recursive: true })
  await page.screenshot({ path: `artifacts/visual-tools/${name}.png`, fullPage: true, animations: 'disabled' })
}
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw Error(logs)
    try { if ((await fetch(base + '/api/health')).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  id = (await request('/pages', 'POST', { title: 'Ferramentas visuais' })).page.id
  browser = await chromium.launch()
  page = await browser.newPage({ viewport: { width: 1440, height: 1100 } })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', dialog => dialog.accept())
  await page.goto(base + '/#/library/' + id)

  await view('mindmap')
  await page.getByRole('button', { name: '+ Subtópico', exact: true }).click()
  await page.getByLabel('Texto do nó selecionado').fill('Ramo A')
  await page.getByRole('button', { name: '+ Tópico irmão', exact: true }).click()
  await page.getByLabel('Texto do nó selecionado').fill('Ramo B com um texto maior para validar as quebras de linha')
  const parent = page.getByLabel('Tópico pai')
  const branchId = await parent.locator('option').filter({ hasText: 'Ramo A' }).getAttribute('value')
  await parent.selectOption(branchId)
  await page.getByRole('button', { name: 'Remover nó', exact: true }).click()
  await page.getByRole('button', { name: 'Desfazer alteração', exact: true }).click()
  const mindmap = await saved('mindmap', data => data.root.children[0]?.children.length === 1)
  assert.equal(mindmap.root.children.length, 1)
  await page.getByRole('button', { name: 'Ajustar mapa', exact: true }).click()
  await screenshot('mindmap')
  const exportedSvg = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar SVG', exact: true }).click()
  assert.match(readFileSync(await (await exportedSvg).path(), 'utf8'), /Ramo A/)

  await view('mermaid')
  await page.getByLabel('Texto da etapa A', { exact: true }).fill('Começar estudo')
  await page.getByRole('button', { name: '+ Decisão', exact: true }).click()
  const decision = page.locator('.studio-flow-node-row input').last()
  await decision.fill('Aprendeu?')
  const targetId = (await decision.getAttribute('aria-label')).replace('Texto da etapa ', '')
  await page.getByLabel('Origem da conexão', { exact: true }).selectOption('B')
  await page.getByLabel('Destino da conexão', { exact: true }).selectOption(targetId)
  await page.getByLabel('Legenda da conexão', { exact: true }).fill('Verificar')
  await page.getByRole('button', { name: 'Conectar etapas', exact: true }).click()
  await page.locator('.block-preview svg').waitFor()
  await saved('mermaid', source => source.includes('Verificar') && source.includes('Aprendeu?'))
  await screenshot('flowchart')
  await page.getByLabel('Modelo de diagrama', { exact: true }).selectOption('sequence')
  await page.getByLabel('Código do fluxograma', { exact: true }).waitFor()
  await page.locator('.block-preview svg').getByText('Revisar tópico', { exact: true }).waitFor()
  await page.getByLabel('Código do fluxograma', { exact: true }).fill('flowchart LR')
  assert.equal(await page.getByLabel('Código do fluxograma', { exact: true }).count(), 1, 'Typing code must not switch away from the source editor')
  await page.getByLabel('Modelo de diagrama', { exact: true }).selectOption('flowchart')
  await page.locator('.studio-flow-node-row').first().waitFor()

  await view('geomap')
  await page.getByRole('button', { name: '+ Marcador no mapa', exact: true }).click()
  const location = await page.locator('.studio-geomap-svg').evaluate(svg => {
    const point = new DOMPoint((-46.63 + 180) * 2, (90 + 23.55) * 2).matrixTransform(svg.getScreenCTM())
    return { x: point.x, y: point.y }
  })
  await page.mouse.click(location.x, location.y)
  await page.getByLabel('Latitude de Ponto 1', { exact: true }).waitFor()
  const geo = await saved('geomap', data => data.pins.length === 1)
  assert.ok(Math.abs(geo.pins[0].lat + 23.55) < .5, JSON.stringify(geo.pins[0]))
  assert.ok(Math.abs(geo.pins[0].lon + 46.63) < .5, JSON.stringify(geo.pins[0]))
  await page.getByLabel('Latitude de Ponto 1', { exact: true }).fill('-23.55')
  await page.getByLabel('Longitude de Ponto 1', { exact: true }).fill('-46.63')
  await saved('geomap', data => data.pins[0].lat === -23.55 && data.pins[0].lon === -46.63)
  await page.locator(`[aria-label="Nome do marcador ${geo.pins[0].id}"]`).fill('São Paulo')
  await screenshot('geomap')

  await view('canvas')
  await page.getByRole('button', { name: '+ Cartão', exact: true }).click()
  const handle = page.getByRole('button', { name: 'Mover cartão Nova nota na tela', exact: true })
  const bounds = await handle.boundingBox()
  await page.mouse.move(bounds.x + 30, bounds.y + 6)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 230, bounds.y + 106, { steps: 10 })
  await page.mouse.up()
  const canvas = await saved('canvas', data => data.nodes[0]?.x > 150)
  assert.ok(canvas.nodes[0].y > 100)
  await page.getByRole('button', { name: 'Desfazer alteração', exact: true }).click()
  await saved('canvas', data => data.nodes[0]?.x === 24)
  await page.getByRole('button', { name: 'Refazer alteração', exact: true }).click()
  await saved('canvas', data => data.nodes[0]?.x > 150)
  await screenshot('canvas')

  await view('kanban')
  await page.getByPlaceholder('+ Novo cartão…').first().fill('Estudar grafos')
  await page.getByPlaceholder('+ Novo cartão…').first().press('Enter')
  await page.locator('.studio-kanban-card-title').fill('Revisar grafos')
  const kanban = await saved('kanban', data => data.columns[0].cards[0]?.title === 'Revisar grafos')
  await page.getByLabel(`Coluna do cartão ${kanban.columns[0].cards[0].id}`).selectOption(kanban.columns[1].id)
  await saved('kanban', data => data.columns[0].cards.length === 0 && data.columns[1].cards.length === 1)

  await view('spreadsheet')
  await page.getByLabel('Célula A1', { exact: true }).evaluate(input => {
    const transfer = new DataTransfer()
    transfer.setData('text/plain', '10\t20\n30\t=SUM(A1:B1)')
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })
  await page.getByLabel('Célula C1', { exact: true }).click()
  assert.equal(await page.getByLabel('Célula B2', { exact: true }).inputValue(), '30')
  await page.getByLabel('Célula A1', { exact: true }).focus()
  await page.keyboard.press('Enter')
  assert.equal(await page.getByLabel('Célula A2', { exact: true }).evaluate(input => input === document.activeElement), true)
  await saved('spreadsheet', data => data.cells.B2 === '=SUM(A1:B1)')
  const csvDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar CSV', exact: true }).click()
  assert.match(readFileSync(await (await csvDownload).path(), 'utf8'), /"30"/)

  await view('datatable')
  await page.getByRole('button', { name: '+ Linha', exact: true }).click()
  await page.getByLabel('Tópico, linha 1', { exact: true }).fill('Tabela editada')
  await saved('datatable', data => data.rows[0]?.cells.c1 === 'Tabela editada')

  await view('dashboard')
  await page.getByRole('button', { name: '+ Barra', exact: true }).click()
  await page.getByLabel('Meta de Nova Meta', { exact: true }).fill('200')
  await page.getByLabel('Valor de Nova Meta', { exact: true }).fill('100')
  await saved('dashboard', data => data.bars[0]?.target === 200 && data.bars[0]?.value === 100)
  assert.match(await page.locator('.studio-dashboard-bars').textContent(), /50%/)

  await view('handwriting')
  const paper = await page.locator('.studio-handwriting-svg').boundingBox()
  await page.mouse.move(paper.x + 40, paper.y + 40)
  await page.mouse.down()
  await page.mouse.move(paper.x + 200, paper.y + 100, { steps: 20 })
  await page.mouse.up()
  await saved('handwriting', data => data.strokes.length === 1 && data.strokes[0].points.length > 10)
  await page.getByRole('button', { name: 'Limpar', exact: true }).click()
  await page.getByRole('button', { name: 'Desfazer alteração', exact: true }).click()
  await saved('handwriting', data => data.strokes.length === 1)

  // Invalid imported documents are rejected before replacing current work.
  const before = await stored('handwriting')
  await page.locator('.studio-tool-actions input[type=file]').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{"title":"invalid","strokes":[null]}') })
  await page.getByRole('alert').filter({ hasText: 'estrutura' }).waitFor()
  assert.deepEqual(await stored('handwriting'), before)
  await page.reload()
  await page.locator('.studio-handwriting-svg path').waitFor()
  // Every type remains usable on a phone without overflowing the page.
  await page.setViewportSize({ width: 390, height: 844 })
  for (const type of ['mindmap', 'mermaid', 'geomap', 'canvas', 'kanban', 'spreadsheet', 'datatable', 'dashboard', 'handwriting']) {
    await view(type)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Mobile overflow: ${type}`)
  }
  await screenshot('mobile')
  assert.deepEqual(errors, [])
  console.log('Visual tools OK: all nine editors, hierarchy, flowchart builder, coordinates, drag, undo/redo, CSV/SVG, formulas, drawing, invalid imports, persistence and mobile layout.')
} catch (error) {
  if (page) await screenshot('failure')
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) { const exit = once(server, 'exit'); server.kill(); await exit }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-visual-tools-'))
  rmSync(directory, { recursive: true, force: true })
}
