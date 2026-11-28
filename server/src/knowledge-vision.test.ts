import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createServer } from 'node:http'
import { buildProviderMessages } from './modules/ai/openai-compat.js'
import { defaultModelProfile } from './modules/ai/types.js'

test('promptMode unrestricted vs tutor produces explicit system prompt separation', () => {
  const baseInput = {
    requestId: '00000000-0000-0000-0000-000000000001',
    action: 'chat' as const,
    messages: [{ role: 'user' as const, content: 'Olá' }],
    selection: '',
    language: 'português'
  }

  const freeMsgs = buildProviderMessages(
    { ...baseInput, promptModeOverride: 'unrestricted' },
    { profile: defaultModelProfile(), sources: [] }
  )
  assert.equal(freeMsgs.some((m) => m.role === 'system'), false)

  const tutorMsgs = buildProviderMessages(
    { ...baseInput, promptModeOverride: 'tutor' },
    { profile: defaultModelProfile(), sources: [] }
  )
  assert.equal(tutorMsgs[0]?.role, 'system')
  assert.match(tutorMsgs[0]?.content || '', /MODO TUTOR/i)
})

test('knowledge documents FTS5 search without AI, RAG integration, and Ollama vision payload', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-know-vis-test-'))
  let capturedBody: Record<string, unknown> | null = null
  const mockOllama = createServer((req, res) => {
    if (req.url === '/api/tags') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ models: [{ name: 'qwen2.5vl:3b', size: 3200000000 }] }))
      return
    }
    if (req.url === '/api/chat') {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        capturedBody = JSON.parse(body)
        res.writeHead(200, { 'content-type': 'application/x-ndjson' })
        res.write(JSON.stringify({ message: { content: 'Texto transcrito da imagem.' }, done: false }) + '\n')
        res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n')
      })
      return
    }
    res.writeHead(404)
    res.end()
  })

  await new Promise<void>((resolveListen) => mockOllama.listen(0, '127.0.0.1', () => resolveListen()))
  const port = (mockOllama.address() as { port: number }).port
  const endpoint = `http://127.0.0.1:${port}`

  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  process.env.CATSTUDY_AI_ENDPOINTS = endpoint

  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const app = createApp()
  let cookie = ''

  const req = (path: string, method = 'GET', data?: unknown) =>
    app.request(`/api${path}`, {
      method,
      headers: {
        origin: 'http://localhost:5173',
        ...(cookie ? { cookie } : {}),
        ...(data !== undefined ? { 'content-type': 'application/json' } : {})
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {})
    })

  try {
    const setup = await req('/auth/setup', 'POST', {
      username: 'ocr-user',
      password: 'ocr-password-123'
    })
    assert.equal(setup.status, 201)
    cookie = setup.headers.get('set-cookie')!.split(';')[0]

    // 1. Save extracted PDF text & search without AI (FTS5)
    const created = await req('/knowledge/documents', 'POST', {
      kind: 'pdf',
      title: 'Livro de Redes Tanenbaum',
      extractedText: 'O protocolo BGP realiza roteamento entre sistemas autônomos na Internet.',
      textOrigin: 'pdf-text'
    })
    assert.equal(created.status, 201)
    const doc = (await created.json()).document

    const search = await req('/knowledge/documents?q=roteamento%20BGP')
    assert.equal(search.status, 200)
    const searchBody = await search.json()
    assert.equal(searchBody.documents.length, 1)
    assert.equal(searchBody.documents[0].id, doc.id)

    // 2. RAG search includes indexed PDF/book documents
    const rag = await req('/ai/sources/search', 'POST', { query: 'protocolo BGP sistemas' })
    assert.equal(rag.status, 200)
    const ragBody = await rag.json()
    assert.ok(ragBody.sources.some((s: { title: string }) => s.title.includes('Tanenbaum')))

    // 3. Configure local AI + send image in unrestricted mode
    assert.equal(
      (
        await req('/ai/settings', 'PUT', {
          mode: 'LOCAL_SERVER',
          endpoint,
          model: 'qwen2.5vl:3b',
          consent: true,
          historyEnabled: false
        })
      ).status,
      200
    )

    const sampleB64 = Buffer.from('fake-jpeg-bytes').toString('base64')
    const chatRes = await req('/ai/chat', 'POST', {
      requestId: '00000000-0000-0000-0000-000000000099',
      action: 'chat',
      messages: [{ role: 'user', content: 'Extraia o texto desta foto de livro.' }],
      images: [sampleB64],
      promptModeOverride: 'unrestricted'
    })
    assert.equal(chatRes.status, 200)
    const streamText = await chatRes.text()
    assert.match(streamText, /Texto transcrito da imagem/)
    assert.ok(capturedBody)
    const sentMessages = (capturedBody as { messages: Array<{ role: string; images?: string[] }> }).messages
    assert.equal(sentMessages.some((m) => m.role === 'system'), false)
    assert.deepEqual(sentMessages.at(-1)?.images, [sampleB64])

    // 4. Delete indexed document
    assert.equal((await req(`/knowledge/documents/${doc.id}`, 'DELETE')).status, 200)
    assert.equal((await req(`/knowledge/documents/${doc.id}`)).status, 404)
  } finally {
    mockOllama.close()
    db.close()
    assert.ok(
      resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
        directory.includes('catstudy-know-vis-test-')
    )
    rmSync(directory, { recursive: true, force: true })
  }
})
