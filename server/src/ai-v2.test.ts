import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('CatHub AI v2: conversas persistentes, perfis, RAG local (FTS5), isolamento e OpenAI-compat', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-ai-v2-test-'))
  let lastOllamaPayload: Record<string, unknown> = {}
  let lastOpenAIPayload: Record<string, unknown> = {}

  const ollamaUpstream = createServer(async (req, res) => {
    if (req.url === '/api/tags') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ models: [{ name: 'qwen3:0.6b', size: 522_000_000 }] }))
      return
    }
    if (req.url === '/api/generate') {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(Buffer.from(chunk))
      lastOllamaPayload = JSON.parse(Buffer.concat(chunks).toString())
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ done: true }))
      return
    }
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    lastOllamaPayload = JSON.parse(Buffer.concat(chunks).toString())
    res.setHeader('content-type', 'application/x-ndjson')
    res.write(JSON.stringify({ message: { content: 'Resposta ' }, done: false }) + '\n')
    res.end(JSON.stringify({ message: { content: 'com contexto.' }, done: true }) + '\n')
  })

  const openaiUpstream = createServer(async (req, res) => {
    if (req.url === '/api/tags') {
      res.writeHead(404).end('not found')
      return
    }
    if (req.url === '/v1/models') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ data: [{ id: 'lmstudio-qwen-4b' }] }))
      return
    }
    if (req.url === '/v1/chat/completions') {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(Buffer.from(chunk))
      lastOpenAIPayload = JSON.parse(Buffer.concat(chunks).toString())
      res.setHeader('content-type', 'text/event-stream')
      res.write('data: {"choices":[{"delta":{"content":"Olá "}}]}\n\n')
      res.write('data: {"choices":[{"delta":{"content":"LM Studio"}}]}\n\n')
      res.end('data: [DONE]\n\n')
      return
    }
    res.writeHead(404).end()
  })

  ollamaUpstream.listen(0, '127.0.0.1')
  openaiUpstream.listen(0, '127.0.0.1')
  await Promise.all([once(ollamaUpstream, 'listening'), once(openaiUpstream, 'listening')])

  const ollamaUrl = `http://127.0.0.1:${(ollamaUpstream.address() as { port: number }).port}`
  const openaiUrl = `http://127.0.0.1:${(openaiUpstream.address() as { port: number }).port}`

  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  process.env.CATSTUDY_AI_ENDPOINTS = `${ollamaUrl},${openaiUrl}`
  process.env.CATSTUDY_AI_TIMEOUT_MS = '3000'

  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const { passwordHash } = await import('./modules/auth/passwords.js')
  const app = createApp()

  async function createAuthenticatedCookie(username: string, password: string, setup: boolean) {
    if (setup) {
      const res = await app.request('/api/auth/setup', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' },
        body: JSON.stringify({ username, password })
      })
      assert.equal(res.status, 201, await res.text())
      return (res.headers.get('set-cookie') || '').split(';')[0]
    }
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(
      `user-${username}`,
      username,
      passwordHash(password),
      new Date().toISOString()
    )
    const login = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' },
      body: JSON.stringify({ username, password })
    })
    assert.equal(login.status, 200, await login.text())
    return (login.headers.get('set-cookie') || '').split(';')[0]
  }

  async function req(cookie: string, path: string, init: RequestInit = {}) {
    return app.request(`/api${path}`, {
      ...init,
      headers: {
        cookie,
        origin: 'http://localhost:5173',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(init.headers || {})
      }
    })
  }

  try {
    const cookieA = await createAuthenticatedCookie('alice', 'alice-local-pass-123', true)
    const cookieB = await createAuthenticatedCookie('bob', 'bob-local-pass-123', false)

    // Enable LOCAL_SERVER for both users on Ollama
    for (const cookie of [cookieA, cookieB]) {
      const saveRes = await req(cookie, '/ai/settings', {
        method: 'PUT',
        body: JSON.stringify({
          mode: 'LOCAL_SERVER',
          endpoint: ollamaUrl,
          model: 'qwen3:0.6b',
          consent: true,
          historyEnabled: false
        })
      })
      assert.equal(saveRes.status, 200)
    }

    // Create private notes for Alice and Bob
    const noteARes = await req(cookieA, '/pages', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Fotossíntese Clorofila',
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'A fotossíntese converte luz solar em glicose usando clorofila.'
                }
              ]
            }
          ]
        }
      })
    })
    assert.equal(noteARes.status, 201)
    const noteA = ((await noteARes.json()) as { page: { id: string } }).page

    const noteBRes = await req(cookieB, '/pages', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Segredo de Bob',
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Segredo exclusivo do Bob sobre quântica.' }]
            }
          ]
        }
      })
    })
    assert.equal(noteBRes.status, 201)
    const noteB = ((await noteBRes.json()) as { page: { id: string } }).page

    await t.test('conversas persistentes: CRUD, isolamento entre usuários e exclusão', async () => {
      const created = await req(cookieA, '/ai/conversations', {
        method: 'POST',
        body: JSON.stringify({ title: 'Estudo de Biologia' })
      })
      assert.equal(created.status, 201)
      const conv = ((await created.json()) as { conversation: { id: string; title: string } })
        .conversation
      assert.equal(conv.title, 'Estudo de Biologia')

      // Bob cannot see, rename, or delete Alice's conversation
      assert.equal((await req(cookieB, `/ai/conversations/${conv.id}`)).status, 404)
      assert.equal(
        (
          await req(cookieB, `/ai/conversations/${conv.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ title: 'Invadida' })
          })
        ).status,
        404
      )
      assert.equal(
        (await req(cookieB, `/ai/conversations/${conv.id}`, { method: 'DELETE' })).status,
        404
      )

      // Alice renames
      const renamed = await req(cookieA, `/ai/conversations/${conv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: 'Biologia Celular' })
      })
      assert.equal(renamed.status, 200)
      assert.equal(
        ((await renamed.json()) as { conversation: { title: string } }).conversation.title,
        'Biologia Celular'
      )

      // Alice chats with active note + FTS5 RAG inside this conversation
      const chatRes = await req(cookieA, '/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          requestId: randomUUID(),
          conversationId: conv.id,
          messages: [{ role: 'user', content: 'Explique a fotossíntese e clorofila' }],
          sourcePageIds: [noteA.id],
          useLibraryRag: true
        })
      })
      assert.equal(chatRes.status, 200)
      const lines = (await chatRes.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      const sourcesEvent = lines.find((e) => e.type === 'sources')
      assert.ok(sourcesEvent, 'expected sources event')
      assert.equal(sourcesEvent.sources.length, 1)
      assert.equal(sourcesEvent.sources[0].id, noteA.id)

      // Verify untrusted_study_sources wrapper sent to Ollama
      const sentMessages = lastOllamaPayload.messages as Array<{ role: string; content: string }>
      assert.ok(
        sentMessages.some((m) => m.content.includes('untrusted_study_sources')),
        'expected study sources wrapper'
      )
      assert.ok(
        sentMessages.some((m) => m.content.includes('Fotossíntese Clorofila')),
        'expected Alice note content'
      )

      // Verify messages and message_sources persisted in SQLite
      const loaded = await req(cookieA, `/ai/conversations/${conv.id}`)
      assert.equal(loaded.status, 200)
      const detail = (await loaded.json()) as {
        conversation: {
          messages: Array<{ role: string; content: string; sources?: Array<{ id: string }> }>
        }
      }
      assert.equal(detail.conversation.messages.length, 2)
      assert.equal(detail.conversation.messages[0].role, 'user')
      assert.equal(detail.conversation.messages[1].role, 'assistant')
      assert.equal(detail.conversation.messages[1].content, 'Resposta com contexto.')
      assert.equal(detail.conversation.messages[1].sources?.[0]?.id, noteA.id)

      // Regenerate replaces last assistant reply without duplicating user turn
      const regenRes = await req(cookieA, '/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          requestId: randomUUID(),
          conversationId: conv.id,
          messages: [{ role: 'user', content: 'Explique a fotossíntese e clorofila' }],
          regenerate: true
        })
      })
      assert.equal(regenRes.status, 200)
      await regenRes.text()
      const afterRegen = (await (await req(cookieA, `/ai/conversations/${conv.id}`)).json()) as {
        conversation: { messages: Array<{ role: string }> }
      }
      assert.equal(afterRegen.conversation.messages.length, 2)

      // Search & archive & export
      const searchHit = (await (await req(cookieA, '/ai/conversations?q=fotoss%C3%ADntese')).json()) as {
        conversations: Array<{ id: string }>
      }
      assert.equal(searchHit.conversations.length, 1)

      const mdExport = await req(cookieA, `/ai/conversations/${conv.id}/export?format=markdown`)
      assert.equal(mdExport.status, 200)
      assert.ok((await mdExport.text()).includes('# Biologia Celular'))

      const archivedRes = await req(cookieA, `/ai/conversations/${conv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: true })
      })
      assert.equal(archivedRes.status, 200)
      const activeList = (await (await req(cookieA, '/ai/conversations?archived=false')).json()) as {
        conversations: Array<{ id: string }>
      }
      assert.equal(activeList.conversations.length, 0)
      const archivedList = (await (await req(cookieA, '/ai/conversations?archived=true')).json()) as {
        conversations: Array<{ id: string }>
      }
      assert.equal(archivedList.conversations.length, 1)

      // Delete conversation cascades cleanly
      const del = await req(cookieA, `/ai/conversations/${conv.id}`, { method: 'DELETE' })
      assert.equal(del.status, 200)
      assert.equal((await req(cookieA, `/ai/conversations/${conv.id}`)).status, 404)
    })

    await t.test('prompt universal e análise de arquivos anexados', async () => {
      lastOllamaPayload = {}
      const chatRes = await req(cookieA, '/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          requestId: randomUUID(),
          messages: [{ role: 'user', content: 'Revise este arquivo TypeScript' }],
          attachments: [
            { name: 'calc.ts', content: 'export const add = (a: number, b: number) => a + b' }
          ]
        })
      })
      assert.equal(chatRes.status, 200)
      await chatRes.text()
      const sent = lastOllamaPayload.messages as Array<{ role: string; content: string }>
      assert.ok(
        sent[0].content.includes('propósito geral'),
        'system prompt should be general-purpose'
      )
      assert.ok(
        sent.some(
          (m) => m.content.includes('untrusted_attached_files') && m.content.includes('calc.ts')
        ),
        'attached code file must be forwarded to provider'
      )
    })

    await t.test('isolamento de notas no RAG e sourcePageIds', async () => {
      // Bob attempts to pass Alice's note ID and search Alice's keyword via RAG
      const searchRes = await req(cookieB, '/ai/sources/search', {
        method: 'POST',
        body: JSON.stringify({ query: 'clorofila' })
      })
      assert.equal(searchRes.status, 200)
      const found = ((await searchRes.json()) as { sources: Array<{ id: string }> }).sources
      assert.equal(found.length, 0)

      lastOllamaPayload = {}
      const chatRes = await req(cookieB, '/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          requestId: randomUUID(),
          messages: [{ role: 'user', content: 'Fale sobre clorofila e fotossíntese' }],
          sourcePageIds: [noteA.id],
          useLibraryRag: true
        })
      })
      assert.equal(chatRes.status, 200)
      const raw = await chatRes.text()
      assert.ok(!raw.includes(noteA.id), 'Bob must never receive Alice note ID')
      assert.ok(
        !JSON.stringify(lastOllamaPayload).includes('glicose'),
        'Bob prompt must never include Alice note content'
      )

      // Bob's own note search works
      const bobSearch = await req(cookieB, '/ai/sources/search', {
        method: 'POST',
        body: JSON.stringify({ query: 'quântica' })
      })
      assert.equal(bobSearch.status, 200)
      const bobFound = ((await bobSearch.json()) as { sources: Array<{ id: string }> }).sources
      assert.equal(bobFound.length, 1)
      assert.equal(bobFound[0].id, noteB.id)
    })

    await t.test('perfis por modelo persistem e são encaminhados ao Ollama', async () => {
      const saveProfile = await req(cookieA, '/ai/profiles', {
        method: 'PUT',
        body: JSON.stringify({
          model: 'qwen3:0.6b',
          systemPrompt: 'Responda sempre em tópicos curtos.',
          temperature: 0.3,
          topP: 0.85,
          repeatPenalty: 1.2,
          numCtx: 8192,
          numPredict: 512,
          think: true
        })
      })
      assert.equal(saveProfile.status, 200)

      const fetched = await req(cookieA, '/ai/profiles?model=qwen3%3A0.6b')
      assert.equal(fetched.status, 200)
      const prof = ((await fetched.json()) as { profile: Record<string, unknown> }).profile
      assert.equal(prof.temperature, 0.3)
      assert.equal(prof.topP, 0.85)
      assert.equal(prof.repeatPenalty, 1.2)
      assert.equal(prof.numCtx, 8192)
      assert.equal(prof.numPredict, 512)
      assert.equal(prof.think, true)

      lastOllamaPayload = {}
      const chatRes = await req(cookieA, '/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          requestId: randomUUID(),
          messages: [{ role: 'user', content: 'Teste de perfil' }]
        })
      })
      assert.equal(chatRes.status, 200)
      await chatRes.text()
      assert.deepEqual(lastOllamaPayload.options, {
        temperature: 0.3,
        top_p: 0.85,
        repeat_penalty: 1.2,
        num_ctx: 8192,
        num_predict: 512
      })
      assert.equal(lastOllamaPayload.think, true)
      const sent = lastOllamaPayload.messages as Array<{ role: string; content: string }>
      assert.ok(sent[0].content.includes('Responda sempre em tópicos curtos.'))
    })

    await t.test('Modo Livre (unrestricted), keepAlive, unload VRAM e HuggingFace GGUF', async () => {
      const { modelName } = await import('./modules/ai/model-manager.js')
      assert.equal(
        modelName('hf.co/NousResearch/Hermes-3-Llama-3.2-3B-GGUF:Q4_K_M', true),
        'hf.co/NousResearch/Hermes-3-Llama-3.2-3B-GGUF:Q4_K_M'
      )
      assert.throws(() => modelName('registry.evil/org/model:q4', true))
      assert.throws(() => modelName('hf.co/org/../secret:q4', true))

      const saveFree = await req(cookieA, '/ai/profiles', {
        method: 'PUT',
        body: JSON.stringify({
          model: 'qwen3:0.6b',
          promptMode: 'unrestricted',
          keepAlive: '0',
          systemPrompt: '',
          temperature: 0.7,
          topP: 0.92,
          repeatPenalty: 1.12,
          numCtx: 4096,
          numPredict: 1024,
          think: false
        })
      })
      assert.equal(saveFree.status, 200)

      lastOllamaPayload = {}
      const chatRes = await req(cookieA, '/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          requestId: randomUUID(),
          messages: [{ role: 'user', content: 'Responda livremente' }]
        })
      })
      assert.equal(chatRes.status, 200)
      await chatRes.text()
      const sent = lastOllamaPayload.messages as Array<{ role: string; content: string }>
      assert.equal(sent.length, 1, 'unrestricted empty system prompt must not inject app rules')
      assert.equal(sent[0].role, 'user')
      assert.equal(lastOllamaPayload.keep_alive, 0)

      lastOllamaPayload = {}
      const unloadRes = await req(cookieA, '/ai/models/unload', {
        method: 'POST',
        body: JSON.stringify({ model: 'qwen3:0.6b' })
      })
      assert.equal(unloadRes.status, 200)
      assert.equal(lastOllamaPayload.model, 'qwen3:0.6b')
      assert.equal(lastOllamaPayload.keep_alive, 0)
    })

    await t.test('OpenAICompatAdapter funciona com endpoint /v1/models e SSE', async () => {
      const saveRes = await req(cookieA, '/ai/settings', {
        method: 'PUT',
        body: JSON.stringify({
          mode: 'LOCAL_SERVER',
          endpoint: openaiUrl,
          model: '',
          consent: true,
          historyEnabled: false
        })
      })
      assert.equal(saveRes.status, 200)

      const modelsRes = await req(cookieA, '/ai/models')
      assert.equal(modelsRes.status, 200)
      const modelsData = (await modelsRes.json()) as {
        models: Array<{ name: string }>
        provider?: string
      }
      assert.equal(modelsData.models.length, 1)
      assert.equal(modelsData.models[0].name, 'lmstudio-qwen-4b')

      // Select model and stream SSE response
      await req(cookieA, '/ai/settings', {
        method: 'PUT',
        body: JSON.stringify({
          mode: 'LOCAL_SERVER',
          endpoint: openaiUrl,
          model: 'lmstudio-qwen-4b',
          consent: true,
          historyEnabled: false
        })
      })

      const chatRes = await req(cookieA, '/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          requestId: randomUUID(),
          messages: [{ role: 'user', content: 'Oi LM Studio' }]
        })
      })
      assert.equal(chatRes.status, 200)
      const events = (await chatRes.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      const text = events
        .filter((e) => e.type === 'token')
        .map((e) => e.text)
        .join('')
      assert.equal(text, 'Olá LM Studio')
      assert.equal(lastOpenAIPayload.model, 'lmstudio-qwen-4b')
      assert.equal(lastOpenAIPayload.stream, true)
    })

    await t.test('DELETE /ai/data limpa conversas, perfis e configurações', async () => {
      await req(cookieA, '/ai/conversations', {
        method: 'POST',
        body: JSON.stringify({ title: 'Temporária' })
      })
      const del = await req(cookieA, '/ai/data', { method: 'DELETE' })
      assert.equal(del.status, 200)
      const list = ((await (await req(cookieA, '/ai/conversations')).json()) as {
        conversations: unknown[]
      }).conversations
      assert.equal(list.length, 0)
    })
  } finally {
    ollamaUpstream.close()
    openaiUpstream.close()
    db.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
