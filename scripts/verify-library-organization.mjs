import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createServer } from 'node:net'

const directory = mkdtempSync(join(tmpdir(), 'catstudy-library-browser-'))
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
const request = async (path, method = 'GET', data) => {
  const response = await fetch(base + '/api' + path, {
    method,
    headers: { origin: base, 'content-type': 'application/json' },
    ...(data === undefined ? {} : { body: JSON.stringify(data) })
  })
  assert.ok(response.ok, `${method} ${path}: ${response.status}`)
  return response.json()
}
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw Error(logs)
    if (
      await fetch(base + '/api/health')
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  await request('/auth/status')
  const create = async (title, parentId = null, folder = false) => {
    const { page } = await request('/pages', 'POST', { title, parentId })
    if (folder)
      await request('/workspace/library', 'PATCH', { id: page.id, kind: 'folder', icon: 'folder' })
    return page.id
  }
  const folder = await create('Projetos', null, true)
  const nested = await create('Pesquisa', folder, true)
  const a = await create('Nota A')
  const b = await create('Nota B')
  const c = await create('Nota C')
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined
  })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => localStorage.setItem('lm-study-theme', 'dark'))
  await page.goto(base)
  await page.getByRole('heading', { name: 'Sua biblioteca' }).waitFor()
  await page.getByLabel('Ordenar biblioteca').selectOption('name')
  await page.getByLabel('Selecionar Nota A', { exact: true }).check()
  await page.getByLabel('Selecionar Nota C', { exact: true }).click({ modifiers: ['Shift'] })
  assert.equal(await page.locator('.knowledge-checkbox input:checked').count(), 3)
  await page.getByRole('button', { name: 'Mover', exact: true }).click()
  await page.getByLabel('Pasta de destino').selectOption(nested)
  await page.getByRole('button', { name: 'Mover para cá' }).click()
  await page.getByRole('status').filter({ hasText: '3 itens movidos' }).waitFor()
  for (const id of [a, b, c]) assert.equal((await request(`/pages/${id}`)).page.parentId, nested)
  await page.locator('.knowledge-open').filter({ hasText: 'Projetos' }).click()
  await page.locator('.knowledge-open').filter({ hasText: 'Pesquisa' }).click()
  await page.getByLabel('Selecionar Nota A', { exact: true }).check()
  await page.getByLabel('Selecionar Nota B', { exact: true }).check()
  const card = (title) =>
    page
      .locator('.knowledge-entry')
      .filter({ has: page.getByRole('button', { name: new RegExp(title) }) })
  // Drag the selection to the root breadcrumb.
  await card('Nota A').dragTo(
    page
      .getByRole('navigation', { name: 'Pastas da biblioteca' })
      .getByRole('button', { name: 'Biblioteca', exact: true })
  )
  await page.getByRole('status').filter({ hasText: '2 itens movidos' }).waitFor()
  for (const id of [a, b]) assert.equal((await request(`/pages/${id}`)).page.parentId, null)
  // Drag to a folder in the sidebar, across folder boundaries.
  await card('Nota C').dragTo(
    page
      .locator('.tree-item')
      .filter({ has: page.getByRole('button', { name: 'Projetos', exact: true }) })
      .first()
  )
  await page.waitForFunction(
    async ({ base, c, folder }) =>
      (await fetch(`${base}/api/pages/${c}`).then((r) => r.json())).page.parentId === folder,
    { base, c, folder }
  )
  await page
    .getByRole('navigation', { name: 'Pastas da biblioteca' })
    .getByRole('button', { name: 'Biblioteca', exact: true })
    .click()
  await page.getByLabel('Selecionar Nota A', { exact: true }).check()
  await page.getByLabel('Selecionar Nota B', { exact: true }).check()
  await page.getByRole('button', { name: 'Excluir', exact: true }).click()
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
  assert.equal((await request(`/pages/${a}`)).page.id, a)
  await page.getByRole('button', { name: 'Excluir', exact: true }).click()
  await page.getByRole('button', { name: 'Excluir permanentemente' }).click()
  await page.getByRole('status').filter({ hasText: 'Itens excluídos' }).waitFor()
  await page.reload()
  await page.getByRole('heading', { name: 'Sua biblioteca' }).waitFor()
  assert.equal(await page.getByLabel('Selecionar Nota A', { exact: true }).count(), 0)
  const d = await create('Nota D')
  await page.reload()
  await page.getByLabel('Selecionar Nota D', { exact: true }).waitFor()
  await card('Nota D').dragTo(card('Projetos'))
  await page.getByRole('status').filter({ hasText: '1 item movido' }).waitFor()
  assert.equal((await request(`/pages/${d}`)).page.parentId, folder)
  await page.getByRole('button', { name: 'Ver como lista' }).click()
  await page.getByLabel('Selecionar Projetos', { exact: true }).focus()
  await page.keyboard.press('Control+a')
  assert.equal(
    await page.locator('.knowledge-checkbox input:checked').count(),
    await page.locator('.knowledge-checkbox input').count()
  )
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.knowledge-checkbox input:checked').count(), 0)
  await page.getByRole('button', { name: 'Ver como grade' }).click()
  // Folder destinations exclude the selected folder and its descendants.
  await page.getByLabel('Selecionar Projetos', { exact: true }).check()
  await page.getByRole('button', { name: 'Mover', exact: true }).click()
  assert.equal(
    await page
      .getByLabel('Pasta de destino')
      .locator(`option[value="${folder}"], option[value="${nested}"]`)
      .count(),
    0
  )
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
  // Batch duplicate & pin/unpin on selected folder
  await page.getByRole('button', { name: 'Favoritar', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'favoritado' }).waitFor()
  await page.getByRole('button', { name: 'Duplicar', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'duplicado' }).waitFor()
  await page.getByLabel('Selecionar Projetos (cópia)', { exact: true }).waitFor()
  // Recursive delete of duplicated folder removes its nested children too
  await page.getByLabel('Selecionar Projetos (cópia)', { exact: true }).check()
  await page.getByRole('button', { name: 'Excluir', exact: true }).click()
  await page.getByLabel(/Excluir também os/, { exact: false }).check()
  await page.getByRole('button', { name: 'Excluir permanentemente' }).click()
  await page.getByRole('status').filter({ hasText: 'excluídos permanentemente' }).waitFor()
  assert.equal(await page.getByLabel('Selecionar Projetos (cópia)', { exact: true }).count(), 0)
  // Drop external Markdown file directly onto folder card Projetos
  const mdDrop = await page.evaluateHandle(() => {
    const dt = new DataTransfer()
    dt.items.add(new File(['# Titulo MD\n\nParagrafo importado'], 'guia.md', { type: 'text/markdown' }))
    return dt
  })
  await card('Projetos').dispatchEvent('drop', { dataTransfer: mdDrop })
  await page.getByRole('status').filter({ hasText: 'Importação concluída' }).waitFor()
  const afterMd = (await request('/pages')).pages
  const importedMd = afterMd.find((p) => p.title === 'guia')
  assert.ok(importedMd, 'guia.md should be imported')
  assert.equal(importedMd.parentId, folder)
  const importedFull = (await request(`/pages/${importedMd.id}`)).page
  assert.equal(importedFull.content.content[0].type, 'heading')
  // Sidebar tree context menu + drag to root
  await page.getByRole('button', { name: 'Mais ações de Projetos', exact: true }).click()
  await page.getByRole('menu', { name: 'Ações na árvore para Projetos' }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Limpar seleção' }).click().catch(() => {})
  mkdirSync('artifacts', { recursive: true })
  await page.screenshot({ path: 'artifacts/library-organization-dark.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.getByLabel('Selecionar Projetos', { exact: true }).check()
  await page.getByRole('button', { name: 'Mover', exact: true }).click()
  assert.equal(
    await page.evaluate(
      () => document.querySelector('dialog').getBoundingClientRect().right <= innerWidth
    ),
    true
  )
  await page.screenshot({ path: 'artifacts/library-organization-mobile.png', fullPage: true })
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
  for (const [width, height] of [[390, 300], [320, 240], [720, 360]]) {
    await page.setViewportSize({ width, height })
    await card('Projetos').evaluate((el, point) => el.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, clientX: point.x, clientY: point.y
    })), { x: width - 2, y: height - 2 })
    const menu = page.getByRole('menu', { name: 'Ações de Projetos', exact: true })
    await menu.waitFor()
    await page.waitForFunction(() => {
      const menu = document.querySelector('.library-context-menu')
      if (!menu) return false
      const bounds = menu.getBoundingClientRect()
      return bounds.left >= 7 && bounds.top >= 7 && bounds.right <= innerWidth - 7 && bounds.bottom <= innerHeight - 7
    })
    await page.screenshot({ path: `artifacts/context-menu-${width}x${height}.png`, fullPage: false })
    await page.setViewportSize({ width: width - 20, height: height - 30 })
    await page.waitForFunction(() => {
      const bounds = document.querySelector('.library-context-menu').getBoundingClientRect()
      return bounds.right <= innerWidth - 7 && bounds.bottom <= innerHeight - 7
    })
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
  }
  await page.setViewportSize({ width: 900, height: 350 })
  await page.locator('.tree-select').filter({ hasText: 'Projetos' }).first().click({ button: 'right' })
  await page.getByRole('menu', { name: 'Ações na árvore para Projetos', exact: true }).waitFor()
  await page.waitForFunction(() => {
    const bounds = document.querySelector('.library-context-menu').getBoundingClientRect()
    return bounds.top >= 7 && bounds.left >= 7 && bounds.right <= innerWidth - 7 && bounds.bottom <= innerHeight - 7
  })
  await page.keyboard.press('Escape')
  assert.deepEqual(errors, [])
  console.log(
    'Library organization OK: Shift selection, batch move/delete, cancellation, breadcrumb and sidebar drag, nested destinations, persistence, dark theme and mobile layout.'
  )
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-library-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
