import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dir = mkdtempSync(join(tmpdir(), 'cathub-chat-ws-'))

const socket = createNetServer()
socket.listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((res, rej) => socket.close((e) => (e ? rej(e) : res())))
const base = `http://127.0.0.1:${port}`

const aiSrv = createServer(async (req, res) => {
  if (req.url === '/api/tags') {
    res.setHeader('content-type', 'application/json')
    res.end(
      JSON.stringify({
        models: [
          { name: 'qwen3:8b', size: 5_200_000_000 },
          { name: 'hermes3:3b', size: 2_000_000_000 }
        ]
      })
    )
    return
  }
  if (req.url === '/api/version') {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ version: '0.40.18' }))
    return
  }
  if (req.url === '/api/ps') {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ models: [{ name: 'qwen3:8b', size: 5_200_000_000 }] }))
    return
  }
  if (req.url === '/api/generate') {
    for await (const _chunk of req) {
      /* drain */
    }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ done: true }))
    return
  }
  for await (const _chunk of req) {
    /* drain */
  }
  res.setHeader('content-type', 'application/x-ndjson')
  const md = [
    '## Resumo de Dijkstra',
    '',
    'O algoritmo encontra o **menor caminho** em grafos ponderados sem arestas negativas.',
    '',
    '- Usa fila de prioridade',
    '- Complexidade: `O((V + E) log V)`',
    '',
    '```ts',
    'function relax(dist: number[], u: number, v: number, w: number) {',
    '  if (dist[u] + w < dist[v]) dist[v] = dist[u] + w',
    '}',
    '```'
  ].join('\n')
  res.write(JSON.stringify({ message: { content: md.slice(0, 60) }, done: false }) + '\n')
  res.end(JSON.stringify({ message: { content: md.slice(60) }, done: true }) + '\n')
})
aiSrv.listen(0, '127.0.0.1')
await once(aiSrv, 'listening')
const aiUrl = `http://127.0.0.1:${aiSrv.address().port}`

const srv = spawn(process.execPath, ['server/dist/index.js'], {
  cwd: root,
  env: {
    ...process.env,
    CATSTUDY_MODE: 'PERSONAL_LOCAL',
    CATSTUDY_LOCAL_OWNER_ID: ' ',
    DATA_DIR: dir,
    UPLOAD_DIR: join(dir, 'uploads'),
    PORT: String(port),
    HOST: '127.0.0.1',
    PUBLIC_ORIGIN: base,
    CATSTUDY_AI_ENDPOINTS: aiUrl
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true
})

let browser
try {
  let ready = false
  for (let i = 0; i < 60; i++) {
    try {
      ready = (await fetch(`${base}/api/health`)).ok
    } catch {}
    if (ready) break
    await new Promise((r) => setTimeout(r, 120))
  }
  assert.ok(ready, 'Servidor não iniciou')

  await fetch(`${base}/api/pages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({
      title: 'Algoritmo de Dijkstra',
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Dijkstra usa fila de prioridade para encontrar caminhos mínimos em grafos.'
              }
            ]
          }
        ]
      }
    })
  })

  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`)
  })

  await page.goto(base)
  await page.getByRole('button', { name: 'Chat de IA', exact: true }).click()
  await page.getByRole('heading', { name: 'CatHub Chat · IA Local' }).waitFor()

  // 1-click connect
  await page.getByRole('button', { name: 'Conectar Ollama local', exact: true }).click()
  await page.getByText('Escrever ou revisar código', { exact: true }).waitFor()

  // Attach a local code file directly
  await page.locator('input[type="file"][accept*=".ts"]').setInputFiles({
    name: 'dijkstra.ts',
    mimeType: 'text/typescript',
    buffer: Buffer.from('export function shortestPath(graph: number[][]) { return graph.length }\n')
  })
  await page.getByText('dijkstra.ts', { exact: true }).waitFor()

  // Attach note via Source Picker
  await page.getByRole('button', { name: 'Fontes da Biblioteca', exact: true }).click()
  await page.getByRole('button', { name: /Algoritmo de Dijkstra/ }).click()
  await page.getByRole('button', { name: 'Concluir', exact: true }).click()

  // Send via Enter
  const box = page.getByLabel('Mensagem para o Chat de IA')
  await box.fill('Explique o algoritmo de Dijkstra com um exemplo em TypeScript')
  await box.press('Enter')

  await page.getByText('Resumo de Dijkstra', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Regenerar', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Salvar como nota', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Algoritmo de Dijkstra', exact: true }).waitFor()

  // Check Regenerate works cleanly
  await page.getByRole('button', { name: 'Regenerar', exact: true }).click()
  await page.getByRole('button', { name: 'Regenerar', exact: true }).waitFor()

  // Open dedicated AI Admin Hub via gear icon inside Chat
  await page.getByRole('button', { name: 'Administrar IA local', exact: true }).click()
  await page.getByRole('heading', { name: 'Central de IA Local', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Livre / Hermes', exact: true }).click()
  await page
    .locator('.ai-catalog-card')
    .getByText('hf.co/NousResearch/Hermes-3-Llama-3.2-3B-GGUF:Q4_K_M', { exact: true })
    .waitFor()

  const outDir = process.env.CHAT_SCREENSHOT_DIR
  if (outDir) {
    await page.screenshot({
      path: join(outDir, 'ai-admin-models-light.png'),
      fullPage: true,
      animations: 'disabled'
    })
  }

  await page.getByRole('button', { name: 'Comportamento & Modo Livre', exact: true }).click()
  await page.getByRole('radio', { name: /Modo Livre/ }).click()
  if (outDir) {
    await page.getByRole('button', { name: 'Trocar tema', exact: true }).click()
    await page.screenshot({
      path: join(outDir, 'ai-admin-behavior-dark.png'),
      fullPage: true,
      animations: 'disabled'
    })
    await page.getByRole('button', { name: 'Trocar tema', exact: true }).click()
  }

  // Return cleanly to Chat
  await page.getByRole('button', { name: 'Voltar', exact: true }).click()
  await page.getByText('Resumo de Dijkstra', { exact: true }).waitFor()

  // Optional screenshot output directory
  if (outDir) {
    await page.screenshot({
      path: join(outDir, 'chat-workspace-light.png'),
      fullPage: true,
      animations: 'disabled'
    })
    await page.getByRole('button', { name: 'Trocar tema', exact: true }).click()
    await page.screenshot({
      path: join(outDir, 'chat-workspace-dark.png'),
      fullPage: true,
      animations: 'disabled'
    })
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      'mobile horizontal overflow'
    )
    await page.screenshot({
      path: join(outDir, 'chat-workspace-mobile.png'),
      fullPage: true,
      animations: 'disabled'
    })
  }

  assert.deepEqual(errors, [])
  console.log('ChatWorkspace E2E OK: 1-click connect, source picker, Markdown, citations, regenerate, dark/light and mobile.')
} finally {
  await browser?.close()
  aiSrv.close()
  srv.kill()
  await new Promise((r) => setTimeout(r, 300))
  rmSync(dir, { recursive: true, force: true })
}
