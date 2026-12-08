import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { verifyCitationMarkers } from './modules/notebooks/citations.js'
import { defaultModelProfile } from './modules/ai/types.js'
import type { ChatInput, NotebookCitation, ProviderAdapter } from './modules/ai/types.js'

test('only issued citation IDs and canonical destinations become clickable evidence', () => {
  const ref: NotebookCitation = { id: randomUUID(), sourceId: randomUUID(), url: '/api/notebooks/book/sources/source/chunks/chunk?revision=1&start=0&end=10', start: 0, end: 10, page: 2, line: 3, revision: 1 }
  const result = verifyCitationMarkers(`Fato [[${ref.id}]]. Outro [[inventado]]. [forjado](/api/notebooks/unknown/chunks/guess).`, new Map([[ref.id, ref]]))
  assert.match(result.text, /\[1\]\(\/api\/notebooks\/book/)
  assert.equal(result.used.length, 1)
  assert.equal(result.warnings.length, 1)
  assert.doesNotMatch(result.text, /\]\(\/api\/notebooks\/unknown/)
  assert.equal(verifyCitationMarkers('Afirmação sem fontes', new Map()).used.length, 0)
})
import { chunkText, cosine } from './modules/notebooks/chunks.js'

test('chunks preserve all text, original offsets, lines, pages and headings across resumed batches', () => {
  const text = '# Introdução\n' + 'contexto inicial '.repeat(500) + '\n--- Página 17 ---\n# Gatos\n' + 'felinos domésticos '.repeat(400) + '\n--- Página 18 ---\nFim.'
  const complete = chunkText(text).chunks
  let cursor = 0
  const resumed: typeof complete = []
  while (cursor < text.length) {
    const batch = chunkText(text, cursor, 2)
    assert.ok(batch.cursor > cursor)
    resumed.push(...batch.chunks); cursor = batch.cursor
  }
  assert.deepEqual(resumed, complete)
  let end = 0
  for (const chunk of complete) {
    assert.ok(chunk.start <= end, 'no missing characters between chunks')
    assert.equal(chunk.text, text.slice(chunk.start, chunk.end))
    assert.equal(chunk.line, text.slice(0, chunk.start).split('\n').length)
    assert.ok(chunk.text.length <= 1800)
    if (chunk.page === 17) assert.doesNotMatch(chunk.text, /Página 18/)
    end = chunk.end
  }
  assert.equal(end, text.length)
  assert.ok(complete.some(c => c.section === 'Gatos' && c.page === 17))
  assert.equal(cosine([1, 0], [1, 0]), 1)
  assert.equal(cosine([1, 0], [1]), 0)
})

test('persistent notebooks: queue checkpoints, scoped hybrid retrieval, locks, updates and chat integration', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cathub-notebooks-'))
  let malformed = false, calls = 0, captured = ''
  const generationRequests: string[] = []
  const upstream = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'qwen3:8b', size: 1 }] })); return }
    const parts: Buffer[] = []
    for await (const chunk of req) parts.push(Buffer.from(chunk))
    const body = Buffer.concat(parts).toString()
    if (req.url === '/api/embed') {
      calls++
      const input = JSON.parse(body).input as string[]
      res.end(JSON.stringify({ embeddings: malformed ? [[]] : input.map(text => /gato|felino/i.test(text) ? [1, 0, 0] : [0, 1, 0]) })); return
    }
    captured = body
    generationRequests.push(body)
    const payload = JSON.parse(body) as { messages: Array<{ role: string; content: string }> }
    const system = payload.messages.filter(m => m.role === 'system').map(m => m.content).join(' ')
    const context = payload.messages.find(m => m.role === 'user' && m.content.startsWith('{"type":"untrusted_study_sources"'))
    const refs = context ? (JSON.parse(context.content) as { sources: Array<{ references?: Array<{ id: string }> }> }).sources.flatMap(s => s.references || []) : []
    const markers = refs.slice(0, 2).map(ref => `[[${ref.id}]]`).join(' ')
    const answer = system.includes('formato Q:') ? `Q: O que são gatos?\nA: Animais domésticos. ${markers}` : `Os gatos são domésticos (Animais, página 17). ${markers}`
    res.setHeader('content-type', 'application/x-ndjson')
    res.end(JSON.stringify({ message: { content: answer }, done: true }) + '\n')
  })
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening')
  const address = upstream.address(); assert.ok(address && typeof address !== 'string')
  const endpoint = `http://127.0.0.1:${address.port}`
  Object.assign(process.env, { DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'), CATSTUDY_MODE: 'AUTHENTICATED',
    CATSTUDY_LOCAL_OWNER_ID: '', PUBLIC_ORIGIN: 'http://localhost:5173', CATSTUDY_AI_ENDPOINTS: endpoint })
  const { createApp } = await import('./app.js')
  const { closeDb, db } = await import('./persistence/connection.js')
  const service = await import('./modules/notebooks/service.js')
  const app = createApp()
  let cookie = ''
  const request = (path: string, method = 'GET', body?: unknown) => app.request('/api' + path, {
    method, headers: { cookie, origin: 'http://localhost:5173', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
  const json = async (path: string, method = 'GET', body?: unknown): Promise<any> => {
    const response = await request(path, method, body)
    assert.ok(response.ok, `${path}: ${await response.clone().text()}`)
    return response.json()
  }
  try {
    const setup = await request('/auth/setup', 'POST', { username: 'reader', password: 'reader-password' })
    cookie = setup.headers.get('set-cookie')!.split(';')[0]
    const { user } = await setup.json() as { user: { id: string } }
    const uid = user.id
    assert.equal((await app.request('/api/notebooks', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{"title":"bad"}' })).status, 403)
    const { notebook: book } = await json('/notebooks', 'POST', { title: 'Pesquisa' })
    assert.equal((await json('/notebooks')).notebooks[0].id, book.id)
    assert.throws(() => service.detail('other-user', book.id), /não encontrado/)
    const fullText = 'Contexto introdutório. '.repeat(5000) + '\n--- Página 17 ---\nGatos são animais domésticos. MARCADOR_FINAL'
    const { notebook: imported } = await json(`/notebooks/${book.id}/sources`, 'POST', { kind: 'pdf', title: 'Animais', text: fullText })
    const source = imported.sources[0]
    assert.equal(source.charCount, fullText.length)
    assert.equal(service.sourceText(uid, book.id, source.id), fullText)
    assert.equal((await service.search(uid, book.id, 'gatos')).sources.length, 0)
    await service.processNotebookQueue()
    const checkpoint = service.detail(uid, book.id).sources[0]
    assert.ok(checkpoint.progress > 0 && checkpoint.progress < 100)
    // A later worker invocation uses the durable cursor, not an in-memory job body.
    for (let i = 0; i < 20 && service.detail(uid, book.id).sources[0].status !== 'ready'; i++) await service.processNotebookQueue()
    let found = await service.search(uid, book.id, 'gatos', 1000)
    assert.match(found.sources[0].snippet, /MARCADOR_FINAL/)
    assert.match(found.sources[0].snippet, /Página 17/)
    assert.ok(found.sources.reduce((n, s) => n + s.snippet.length, 0) <= 1000)
    await json(`/notebooks/${book.id}/sources/${source.id}`, 'PATCH', { enabled: false })
    assert.equal((await service.search(uid, book.id, 'gatos')).sources.length, 0)
    await json(`/notebooks/${book.id}/sources/${source.id}`, 'PATCH', { enabled: true })
    const other = service.create(uid, { title: 'Separado' })
    service.addSource(uid, other.id, { kind: 'text', title: 'Privado', text: 'Gatos MARCADOR_OUTRO_CADERNO' })
    await service.processNotebookQueue()
    assert.doesNotMatch(JSON.stringify(await service.search(uid, book.id, 'gatos')), /MARCADOR_OUTRO_CADERNO/)
    await json(`/notebooks/${book.id}`, 'PATCH', { embeddingEndpoint: endpoint, embeddingModel: 'test-embed' })
    for (let i = 0; i < 40 && service.detail(uid, book.id).sources[0].semanticStatus !== 'ready'; i++) await service.processNotebookQueue()
    assert.equal(service.detail(uid, book.id).sources[0].semanticStatus, 'ready')
    found = await service.search(uid, book.id, 'felinos', 1500)
    assert.equal(found.mode, 'hybrid')
    assert.match(found.sources[0].snippet, /Gatos/)
    assert.ok(calls > 1)
    malformed = true
    found = await service.search(uid, book.id, 'gatos')
    assert.equal(found.mode, 'textual')
    assert.match(found.warnings.join(' '), /semântica indisponível/)
    malformed = false
    const { page } = await json('/pages', 'POST', { title: 'Nota viva', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Gatos NOTA_ANTIGA' }] }] } })
    await json(`/notebooks/${book.id}/sources`, 'POST', { kind: 'note', originalId: page.id })
    for (let i = 0; i < 8; i++) await service.processNotebookQueue()
    const noteSource = service.detail(uid, book.id).sources.find(s => s.originalId === page.id)!
    await json(`/pages/${page.id}`, 'PATCH', { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Gatos NOTA_ATUALIZADA' }] }] } })
    const stale = await service.search(uid, book.id, 'gatos')
    assert.doesNotMatch(JSON.stringify(stale.sources), /NOTA_ANTIGA/)
    assert.match(stale.warnings.join(' '), /reindexação/)
    for (let i = 0; i < 8; i++) await service.processNotebookQueue()
    await json(`/pages/${page.id}/password`, 'POST', { password: 'folder-password' })
    await json(`/pages/${page.id}/lock-session`, 'POST')
    assert.equal((await request(`/notebooks/${book.id}/sources/${noteSource.id}/text`)).status, 404)
    const locked = await service.search(uid, book.id, 'gatos')
    assert.ok(!locked.sources.some(s => s.id === noteSource.id))
    assert.equal(service.detail(uid, book.id).sources.find(s => s.id === noteSource.id)!.status, 'blocked')
    await json('/ai/settings', 'PUT', { mode: 'LOCAL_SERVER', endpoint, model: 'qwen3:8b', consent: true, historyEnabled: false })
    const { conversation } = await json('/ai/conversations', 'POST', { title: 'Pergunta no caderno' })
    const reply = await request('/ai/chat', 'POST', { requestId: randomUUID(), conversationId: conversation.id, notebookId: book.id,
      messages: [{ role: 'user', content: 'O que são gatos?' }] })
    assert.equal(reply.status, 200, await reply.clone().text())
    const stream = await reply.text()
    assert.match(stream, /Os gatos são domésticos/)
    assert.match(captured, /CADERNO DE ANÁLISE/)
    assert.match(captured, /MARCADOR_FINAL/)
    assert.doesNotMatch(captured, /NOTA_ATUALIZADA|MARCADOR_OUTRO_CADERNO/)
    assert.equal((await json(`/ai/conversations/${conversation.id}`)).conversation.notebookId, book.id)
    const beforeMaterial = generationRequests.length
    const fromSavedAnswer = await request('/ai/chat', 'POST', { requestId: randomUUID(), notebookId: book.id, conversationId: conversation.id,
      notebookBasedOn: 1, notebookMaterial: 'flashcards', messages: [{ role: 'user', content: 'Crie flashcards desta resposta' }] })
    const materialStream = await fromSavedAnswer.text()
    assert.doesNotMatch(materialStream, /"type":"error"/)
    assert.match(materialStream, /Material derivado da resposta anterior/)
    assert.ok(generationRequests.slice(beforeMaterial).some(body => body.includes('Os gatos são domésticos')))
    assert.equal((await request('/ai/chat', 'POST', { requestId: randomUUID(), notebookId: book.id, conversationId: conversation.id,
      notebookBasedOn: 0, notebookMaterial: 'flashcards', messages: [{ role: 'user', content: 'Crie flashcards' }] })).status, 400)
    const saved = (await json(`/ai/conversations/${conversation.id}`)).conversation.messages[1]
    const reference = saved.sources[0].citations[0]
    const evidence = await request(reference.url.replace('/api', '') + '&format=json')
    assert.equal(evidence.status, 200)
    assert.match((await evidence.json() as { quote: string }).quote, /MARCADOR_FINAL/)
    const html = await request(reference.url.replace('/api', ''))
    assert.match(await html.text(), /<mark>/)
    const study = service.create(uid, { title: 'Análises completas' })
    const long = 'RESUMO_INICIO\n' + 'Detalhes de história e conceitos. '.repeat(160) + '\nRESUMO_MEIO\n' + 'Argumentos e ressalvas. '.repeat(160) + '\nRESUMO_FIM'
    service.addSource(uid, study.id, { kind: 'text', title: 'Fonte A', text: long })
    service.addSource(uid, study.id, { kind: 'text', title: 'Fonte B', text: 'FONTE_B_EXCLUSIVA: posição complementar e uma lacuna explícita.' })
    for (let i = 0; i < 10 && service.detail(uid, study.id).sources.some(s => s.status !== 'ready'); i++) await service.processNotebookQueue()
    const beforeSummary = generationRequests.length
    const summaryReply = await request('/ai/chat', 'POST', { requestId: randomUUID(), notebookId: study.id, notebookAnalysis: 'summary', messages: [{ role: 'user', content: 'Resumo completo' }] })
    const summaryStream = await summaryReply.text()
    assert.doesNotMatch(summaryStream, /"type":"error"/)
    assert.match(summaryStream, /Cobertura:/)
    const requests = generationRequests.slice(beforeSummary)
    assert.ok(requests.length > 3, 'full summary uses multiple reading and consolidation calls')
    for (const token of ['RESUMO_INICIO', 'RESUMO_MEIO', 'RESUMO_FIM', 'FONTE_B_EXCLUSIVA']) assert.ok(requests.some(body => body.includes(token)), `${token} reached a reading call`)
    const compareReply = await request('/ai/chat', 'POST', { requestId: randomUUID(), notebookId: study.id, notebookAnalysis: 'compare', messages: [{ role: 'user', content: 'Compare as fontes' }] })
    const comparison = await compareReply.text()
    assert.doesNotMatch(comparison, /"type":"error"/)
    assert.match(comparison, /Síntese de cada fonte consultada/)
    assert.match(comparison, /Fonte A/)
    assert.match(comparison, /Fonte B/)
    const { prepareAnalysis } = await import('./modules/notebooks/analysis.js')
    const controller = new AbortController()
    let mapCalls = 0, completed = false
    const cancelAdapter: ProviderAdapter = { id: 'cancel-fixture', models: async () => [], async *generate() {
      mapCalls++; controller.abort(new Error('cancelled-by-test')); yield 'síntese parcial'
    } }
    const exhaustiveInput: ChatInput = { requestId: randomUUID(), notebookId: study.id, notebookAnalysis: 'summary', action: 'chat', selection: '', language: 'português', messages: [{ role: 'user', content: 'Resuma' }] }
    await assert.rejects(async () => {
      for await (const event of prepareAnalysis({ uid, input: exhaustiveInput, settings: { mode: 'LOCAL_SERVER', endpoint, model: 'qwen3:8b', consent: true, historyEnabled: false },
        adapter: cancelAdapter, profile: defaultModelProfile(), budget: 5000, signal: controller.signal, checkConsent: () => {}, onActivity: () => {} })) if (event.type === 'prepared') completed = true
    }, /cancelled-by-test/)
    assert.equal(mapCalls, 1)
    assert.equal(completed, false, 'a cancelled partial reading is never presented as complete')
    const flashcardReply = await request('/ai/chat', 'POST', { requestId: randomUUID(), notebookId: study.id, notebookMaterial: 'flashcards', messages: [{ role: 'user', content: 'Gere flashcards de história' }] })
    assert.match(await flashcardReply.text(), /Q: O que são gatos/)
    const onlyB = service.detail(uid, study.id).sources.find(s => s.title === 'Fonte B')!
    service.changeSource(uid, study.id, onlyB.id, { enabled: false })
    const incompleteComparison = await request('/ai/chat', 'POST', { requestId: randomUUID(), notebookId: study.id, notebookAnalysis: 'compare', messages: [{ role: 'user', content: 'Compare' }] })
    assert.match(await incompleteComparison.text(), /pelo menos duas fontes/)
    const chunksBefore = (db.prepare('SELECT count(*) AS n FROM analysis_chunks WHERE source_id=?').get(source.id) as { n: number }).n
    assert.ok(chunksBefore > 1)
    service.changeSource(uid, book.id, source.id, { retry: true })
    assert.equal((await request(reference.url.replace('/api', ''))).status, 409)
    await json(`/notebooks/${book.id}/sources/${source.id}`, 'DELETE')
    assert.equal((db.prepare('SELECT count(*) AS n FROM analysis_chunks WHERE source_id=?').get(source.id) as { n: number }).n, 0)
    await json(`/notebooks/${book.id}`, 'DELETE')
    assert.equal((await json(`/ai/conversations/${conversation.id}`)).conversation.notebookId, null)
  } finally {
    service.stopNotebookWorker(); closeDb(); upstream.closeAllConnections()
    await new Promise<void>(resolve => upstream.close(() => resolve()))
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-notebooks-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
