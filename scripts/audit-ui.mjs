import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const directory = mkdtempSync(join(tmpdir(), 'cathub-ui-audit-'))
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: { ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'),
    CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', HOST: '127.0.0.1',
    PORT: String(port), PUBLIC_ORIGIN: base }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
let logs = '', browser
server.stdout.on('data', chunk => { logs += chunk })
server.stderr.on('data', chunk => { logs += chunk })
try {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(logs)
    try { if ((await fetch(base + '/api/health')).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(10000)
  const errors = []
  const metadataContrast = () => page.evaluate(() => {
    const element = document.querySelector('.knowledge-entry-footer small')
    const foreground = getComputedStyle(element).color
    const background = getComputedStyle(element.closest('.knowledge-entry')).backgroundColor
    const luminance = value => {
      const channels = value.match(/[\d.]+/g).slice(0, 3).map(Number).map(channel => {
        const v = channel / 255
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
      })
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
    }
    const a = luminance(foreground), b = luminance(background)
    return { foreground, background, fontSize: getComputedStyle(element).fontSize,
      ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }
  })
  page.on('pageerror', error => errors.push(error.message))
  mkdirSync('artifacts/ui-audit', { recursive: true })
  await page.goto(base)
  await page.locator('.home-content-grid').waitFor()
  await page.getByRole('button', { name: 'Criar primeira nota', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Importar', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: 'Importar arquivos', exact: true }).isVisible(), true)
  assert.equal(await page.getByRole('button', { name: 'Importar pasta', exact: true }).isVisible(), true)
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('button', { name: 'Importar', exact: true }).getAttribute('aria-expanded'), 'false')
  await page.screenshot({ path: 'artifacts/ui-audit/desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.locator('.home-content-grid').waitFor()
  const headerHeight = await page.locator('.topbar').evaluate(el => el.getBoundingClientRect().height)
  assert.ok(headerHeight <= 64, `Mobile header: ${headerHeight}px`)
  await page.getByRole('button', { name: 'Ações', exact: true }).click()
  await page.getByRole('button', { name: 'Atalhos de teclado', exact: true }).click()
  await page.getByRole('dialog', { name: 'Atalhos de teclado', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog', { name: 'Atalhos de teclado', exact: true }).waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Mais', exact: true }).click()
  await page.getByRole('button', { name: 'Agenda Conectada', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.screenshot({ path: 'artifacts/ui-audit/mobile.png', fullPage: true, animations: 'disabled' })
  const overflow = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }))
  const notes = []
  for (let i = 0; i < 12; i++) {
    const response = await fetch(base + '/api/pages', {
      method: 'POST', headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify({ title: `Estudo ${i + 1}`, content: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Material para revisão e planejamento.' }] }
      ] } })
    })
    if (!response.ok) throw Error(`Seed HTTP ${response.status}`)
    notes.push((await response.json()).page)
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(base + '/#/library')
  await page.reload()
  await page.locator('.knowledge-entry').first().waitFor()
  const lightMetadata = await metadataContrast()
  assert.ok(lightMetadata.ratio >= 4.5, `Light metadata contrast: ${lightMetadata.ratio}`)
  assert.equal(await page.getByRole('textbox', { name: 'Buscar páginas', exact: true }).count(), 0)
  await page.getByRole('button', { name: 'Buscar documentos', exact: true }).click()
  await page.locator('.library-search input:focus').waitFor()
  await page.screenshot({ path: 'artifacts/ui-audit/library-populated.png', fullPage: true })
  const workers = []
  page.on('worker', worker => workers.push(worker.url()))
  await page.getByRole('button', { name: 'Mais', exact: true }).click()
  await page.getByRole('button', { name: 'Grafo de conhecimento', exact: true }).click()
  await page.locator('.graph-node').first().waitFor()
  if (!workers.some(url => url.includes('layout.worker'))) throw Error('Layout worker not started')
  await page.getByRole('textbox', { name: 'Filtrar nós do grafo' }).fill('Estudo 1')
  await page.waitForFunction(() => document.querySelectorAll('.graph-node').length === 4)
  await page.screenshot({ path: 'artifacts/ui-audit/graph.png', fullPage: true })
  await page.goto(base + '/#/library/' + notes[0].id)
  await page.locator('.tiptap-body').waitFor()
  assert.equal(await page.locator('.note-workspace').getAttribute('data-document-mode'), 'reading')
  assert.equal(await page.getByRole('button', { name: 'Adicionar imagem', exact: true }).isVisible(), false)
  await page.getByRole('button', { name: 'Mais ferramentas', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: 'Adicionar imagem', exact: true }).isVisible(), true)
  await page.getByRole('button', { name: 'Menos ferramentas', exact: true }).click()
  await page.screenshot({ path: 'artifacts/ui-audit/editor.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'artifacts/ui-audit/editor-mobile.png', fullPage: true, animations: 'disabled' })
  const mobileEditor = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }))
  assert.equal(mobileEditor.width, mobileEditor.scrollWidth)
  await page.getByRole('button', { name: 'Ações', exact: true }).click()
  await page.getByRole('button', { name: 'Trocar tema', exact: true }).click()
  await page.getByRole('button', { name: 'Ações', exact: true }).click()
  await page.screenshot({ path: 'artifacts/ui-audit/editor-dark-mobile.png', fullPage: true, animations: 'disabled' })
  const mobileSections = []
  for (const [section, label] of [['studies', 'Estudos'], ['calendar', 'Agenda'], ['finance', 'Finanças'],
    ['drive-vault', 'Drive'], ['plugins', 'Hub'], ['chat', 'IA']]) {
    await page.goto(base + '/#/' + section)
    await page.waitForFunction(label => [...document.querySelectorAll('.header-nav [aria-current="page"]')]
      .some(el => el.getClientRects().length && el.textContent.trim() === label), label)
    await page.getByRole('button', { name: 'Ações', exact: true }).waitFor()
    const bounds = await page.getByRole('button', { name: 'Ações', exact: true })
      .evaluate(el => ({ right: el.getBoundingClientRect().right, height: el.closest('header').getBoundingClientRect().height }))
    assert.ok(bounds.right <= 390, `${section}: actions outside screen`)
    assert.ok(bounds.height <= 72, `${section}: tall header ${bounds.height}px`)
    await page.screenshot({ path: `artifacts/ui-audit/${section}-mobile.png`, fullPage: true, animations: 'disabled' })
    mobileSections.push({ section, ...bounds })
  }
  await page.goto(base + '/#/library')
  await page.locator('.knowledge-entry').first().waitFor()
  const darkMetadata = await metadataContrast()
  assert.ok(darkMetadata.ratio >= 4.5, `Dark metadata contrast: ${darkMetadata.ratio}`)
  await page.screenshot({ path: 'artifacts/ui-audit/library-dark-mobile.png', fullPage: true, animations: 'disabled' })
  if (errors.length) throw Error(errors.join('\n'))
  writeFileSync('artifacts/ui-audit/results.json', JSON.stringify({ errors, mobile: overflow, mobileEditor, headerHeight, mobileSections,
    metadataContrast: { light: lightMetadata, dark: darkMetadata }, workers,
    checked: ['empty library CTA', 'import menu and Escape', 'mobile actions and shortcuts dialog', 'navigation menu',
      'unified library search', 'populated library', 'mobile', 'graph worker', 'graph filter', 'reading default',
      'advanced editor tools', 'mobile editor', 'mobile dark theme'] }, null, 2))
  console.log(JSON.stringify({ errors, mobile: overflow, workers }))
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  if (!resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-ui-audit-'))
    throw Error('Unexpected audit data path')
  rmSync(directory, { recursive: true, force: true })
}
