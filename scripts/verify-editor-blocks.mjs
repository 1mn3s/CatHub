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
  '["legacy-tag"]',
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
  const errors = []
  mkdirSync('artifacts', { recursive: true })
  await fetch(base + '/api/pages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ title: 'Segundo documento' })
  }).then((r) => r.json())
  const text = (value) => ({ type: 'text', text: value })
  const para = (value) => ({ type: 'paragraph', content: [text(value)] })
  const code = (language, value) => ({
    type: 'codeBlock',
    attrs: { language },
    content: value ? [text(value)] : []
  })
  const imageForm = new FormData()
  imageForm.append(
    'file',
    new Blob(
      [
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=',
          'base64'
        )
      ],
      { type: 'image/png' }
    ),
    'local.png'
  )
  const uploadResponse = await fetch(base + '/api/uploads', {
    method: 'POST',
    headers: { origin: base },
    body: imageForm
  })
  assert.ok(uploadResponse.ok)
  const image = await uploadResponse.json()
  const fixture = {
    type: 'doc',
    content: [
      para('Documento com blocos preservados'),
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: ['Coluna A', 'Coluna B'].map((v) => ({
              type: 'tableHeader',
              attrs: { colwidth: [480] },
              content: [para(v)]
            }))
          },
          {
            type: 'tableRow',
            content: ['Valor A', 'Valor B'].map((v) => ({ type: 'tableCell', content: [para(v)] }))
          }
        ]
      },
      {
        type: 'taskList',
        content: [
          { type: 'taskItem', attrs: { checked: false }, content: [para('Tarefa persistente')] }
        ]
      },
      {
        type: 'details',
        attrs: { open: true },
        content: [
          { type: 'detailsSummary', content: [text('Resumo expansivel')] },
          { type: 'detailsContent', content: [para('Corpo expansivel')] }
        ]
      },
      {
        type: 'columns',
        content: ['Esquerda', 'Direita'].map((v) => ({ type: 'column', content: [para(v)] }))
      },
      { type: 'image', attrs: { src: image.url, width: 160, height: 160, alt: 'Imagem local' } },
      code('javascript', 'const answer = 42; //' + 'x'.repeat(300)),
      code('latex', 'E = mc^2'),
      code('mermaid', 'graph LR\n A[Ideia] --> B[Estudo]'),
      code('chart', '[2,5,3,8,6]'),
      code('calculator', ''),
      code('mermaid', 'graph LR\n A[Unsafe] --> B[https://example.com]'),
      para('Fim do documento')
    ]
  }
  const patch = await fetch(base + '/api/pages/existing-note', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ content: fixture })
  })
  assert.ok(patch.ok, await patch.text())
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const external = []
  page.on('pageerror', (error) => errors.push(error.message))
  await context.route('**/*', async (route) => {
    if (
      !route
        .request()
        .url()
        .startsWith(base + '/')
    ) {
      external.push(route.request().url())
      await route.abort()
    } else await route.continue()
  })
  await page.goto(base)
  await page.locator('.knowledge-open').filter({ hasText: 'Nota preservada' }).click()
  const editor = page.getByRole('textbox', { name: 'Conte\u00fado do editor' })
  await editor.waitFor()
  await page.getByRole('button', { name: 'Depois', exact: true }).click({ timeout: 1500 }).catch(() => {})
  assert.equal(await editor.locator('table').count(), 1)
  assert.equal(await editor.locator('.document-columns > div').count(), 2)
  await editor.locator('.hljs-keyword').first().waitFor()
  const localImage = editor.getByRole('img', { name: 'Imagem local' })
  await localImage.click()
  await editor.getByRole('button', { name: /Auto \(lado a lado/ }).click()
  const handle = editor.getByRole('button', { name: 'Redimensionar imagem pela direita' })
  await handle.scrollIntoViewIfNeeded()
  const handleBox = await handle.boundingBox()
  await page.mouse.move(handleBox.x + 3, handleBox.y + 3)
  await page.mouse.down()
  await page.mouse.move(handleBox.x + 43, handleBox.y + 43)
  await page.mouse.up()
  await editor.getByRole('button', { name: 'Recolher bloco', exact: true }).click()
  await editor.getByRole('checkbox').check()
  await page.keyboard.press('Control+s')
  await page.getByText('Salvo neste dispositivo', { exact: true }).waitFor()
  const blocks = page.locator('.code-block-shell')
  const byLanguage = (lang) =>
    blocks
      .filter({
        has: page.locator(`select[aria-label="Linguagem do bloco"] option[value="${lang}"]:checked`)
      })
      .first()
  for (const language of ['latex', 'mermaid', 'chart', 'calculator']) {
    await byLanguage(language).getByRole('button', { name: 'Mostrar pr\u00e9via' }).click()
  }
  await blocks
    .filter({ has: page.locator('option[value="mermaid"]:checked') })
    .last()
    .getByRole('button', { name: 'Mostrar pr\u00e9via' })
    .click()
  await page.getByRole('alert').filter({ hasText: 'Use diagramas sem diretivas' }).waitFor()
  await page.locator('.katex').first().waitFor()
  await page.locator('[aria-label="Pr\u00e9via mermaid"] svg').waitFor()
  await page.getByRole('img', { name: 'Gr\u00e1fico de linhas dos valores do bloco' }).waitFor()
  await page.getByLabel('Primeiro n\u00famero').fill('8')
  await page.getByLabel('Segundo n\u00famero').fill('2')
  await page.locator('.interactive-calculator select').selectOption('/')
  assert.equal(await page.locator('.interactive-calculator output').textContent(), '4')
  await page.keyboard.press('Control+s')
  await page.getByText('Salvo neste dispositivo', { exact: true }).waitFor()
  await page.locator('.note-main').evaluate((el) => {
    el.scrollTop = 0
  })
  await page.screenshot({ path: 'artifacts/editor-blocks-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(
    () => document.querySelector('#app-sidebar')?.getBoundingClientRect().right <= 0
  )
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.equal(
    await page.locator('.note-main').evaluate((el) => el.scrollWidth <= el.clientWidth),
    true
  )
  assert.equal(
    await editor.locator('.tableWrapper').evaluate((el) => el.scrollWidth > el.clientWidth),
    true
  )
  assert.equal(
    await byLanguage('javascript')
      .locator('pre')
      .evaluate((el) => el.scrollWidth > el.clientWidth),
    true
  )
  await page.screenshot({ path: 'artifacts/editor-blocks-mobile.png' })
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.reload()
  await page.waitForFunction(
    () =>
      document.querySelector('[aria-label="Título da página"]')?.value === 'Nota preservada' ||
      !!document.querySelector('.knowledge-open')
  )
  const recentCard = page.locator('.knowledge-open').filter({ hasText: 'Nota preservada' })
  if (await recentCard.isVisible()) await recentCard.click()
  await editor.waitFor()
  assert.equal(await editor.getByRole('checkbox').isChecked(), true)
  await editor.getByRole('button', { name: 'Expandir bloco', exact: true }).waitFor()
  await byLanguage('calculator').getByRole('button', { name: 'Mostrar pr\u00e9via' }).click()
  await page.waitForFunction(
    () => document.querySelector('.interactive-calculator output')?.textContent === '4'
  )
  const saved = await fetch(base + '/api/pages/existing-note').then((r) => r.json())
  assert.equal(saved.page.content.content.filter((n) => n.type === 'codeBlock').length, 6)
  assert.deepEqual(saved.page.tags, ['legacy-tag'])
  assert.ok(saved.page.content.content.find((n) => n.type === 'image').attrs.width > 160)
  const markdown = await fetch(base + '/api/pages/existing-note/markdown').then((r) => r.text())
  assert.match(markdown, /\[x\]/)
  assert.match(markdown, /cathub-layout/)
  assert.match(markdown, /```mermaid/)
  // A separate empty document exercises title/tab keyboard flow, slash insertion and internal navigation.
  await page.locator('.tree-select').filter({ hasText: 'Segundo documento' }).click()
  await page.waitForFunction(
    () =>
      document.querySelector('[aria-label="T\u00edtulo da p\u00e1gina"]')?.value ===
      'Segundo documento'
  )
  await editor.waitFor()
  const titleInput = page.locator('[aria-label="T\u00edtulo da p\u00e1gina"]')
  await titleInput.focus()
  await page.keyboard.press('Enter')
  assert.equal(
    await page.evaluate(() => document.activeElement?.classList.contains('tiptap-body')),
    true
  )
  await page.keyboard.press('Tab')
  await page.keyboard.type('Recuado')
  assert.equal(
    await page.evaluate(() => document.activeElement?.classList.contains('tiptap-body')),
    true
  )
  assert.equal(await editor.locator('p').first().getAttribute('data-indent'), '1')
  assert.equal(await editor.locator('p').first().textContent(), 'Recuado')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await editor.locator('p').first().getAttribute('data-indent'), null)
  assert.equal(
    await page.evaluate(() => document.activeElement?.classList.contains('tiptap-body')),
    true
  )
  assert.equal(await editor.locator('p').first().textContent(), 'Recuado')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowUp')
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute('aria-label')),
    'T\u00edtulo da p\u00e1gina'
  )
  // Auto-wrap selection with quotes + Ctrl+F visual decoration highlight + Alt+Arrow block move
  await editor.fill('Linha A')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Linha B')
  await page.keyboard.press('Alt+ArrowUp')
  assert.equal(await editor.locator('p').first().textContent(), 'Linha B')
  assert.equal(await editor.locator('p').nth(1).textContent(), 'Linha A')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('Palavra')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('"')
  assert.equal(await editor.locator('p').first().textContent(), '"Palavra"')
  await page.keyboard.press('Control+f')
  await page.getByLabel('Localizar na nota').fill('Palavra')
  await editor.locator('.editor-search-match.is-active').waitFor()
  await page.keyboard.press('Escape')
  // Accent-insensitive slash search (/codigo -> Código)
  await editor.fill('/codigo')
  await page.getByRole('menu', { name: 'Comandos do editor' }).getByText('C\u00f3digo', { exact: true }).waitFor()
  await editor.fill('/Tabela')
  await page.getByRole('menu', { name: 'Comandos do editor' }).waitFor()
  await page.keyboard.press('Tab')
  await editor.locator('table').waitFor()
  assert.equal(await editor.locator('tr').count(), 3)
  await page.getByRole('button', { name: 'Adicionar linha', exact: true }).click()
  await editor.locator('tr').nth(3).waitFor()
  assert.equal(await editor.locator('tr').count(), 4)
  await page.getByRole('button', { name: 'Excluir tabela', exact: true }).click()
  await editor.locator('table').waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Mais ferramentas', exact: true }).click()
  await page.getByLabel('Link interno', { exact: true }).selectOption('existing-note')
  await page.keyboard.press('Control+s')
  await page.getByText('Salvo neste dispositivo', { exact: true }).waitFor()
  await editor.locator('a[href="#document=existing-note"]').click()
  await page.waitForFunction(
    () =>
      document.querySelector('[aria-label="T\u00edtulo da p\u00e1gina"]')?.value ===
      'Nota preservada'
  )
  assert.deepEqual(external, [])
  await context.close()
  assert.deepEqual(errors, [])
  assert.equal((await (await fetch(base + '/api/ai/settings')).json()).settings.mode, 'OFF')
  console.log(
    'Editor blocks OK: table/slash controls, checklist persistence, columns/details, highlighted code, LaTeX/Mermaid/chart/calculator previews, local fonts, internal links, reload/export and mobile overflow.'
  )
} catch (error) {
  const failedPage = browser?.contexts()[0]?.pages()[0]
  if (failedPage) {
    await failedPage.screenshot({ path: 'artifacts/editor-blocks-failure.png', fullPage: true })
    console.error((await failedPage.locator('main').innerText()).slice(-2000))
  }
  throw error
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-local-browser-'))
  rmSync(directory, { recursive: true, force: true })
}
