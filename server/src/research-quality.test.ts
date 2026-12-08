import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fetchPublicPage, isPublicAddress, isSafePublicUrl } from './modules/ai/public-page.js'
import { fitResearchContext, normalizedResearchUrl, rankResearchSources, relevantPagePassages, verifyWebResearchLinks } from './modules/ai/research-ranking.js'
import { buildDeepResearchQueries, extractReadableTextFromHtml, fetchReadablePageExcerpt } from './modules/ai/deep-research.js'
import { searchWebForAi } from './modules/ai/web-search.js'
import { buildProviderMessages } from './modules/ai/openai-compat.js'
import { defaultModelProfile } from './modules/ai/types.js'
import type { ChatSource } from './modules/ai/types.js'

test('research keeps domain filters and quoted intent; ranks relevant diverse sources and deduplicates tracking URLs', async () => {
  const queries = buildDeepResearchQueries('Pesquise "WAL checkpoint" site:sqlite.org 2026')
  assert.ok(queries.every(query => query.includes('site:sqlite.org')))
  assert.ok(queries[0].includes('"WAL checkpoint"'))
  const sources: ChatSource[] = [
    { id: 'a', title: 'WAL checkpoint', url: 'https://sqlite.org/wal?utm_source=a', snippet: 'WAL checkpoint A', origin: 'web' },
    { id: 'duplicate', title: 'Duplicate', url: 'https://sqlite.org/wal?utm_source=b', snippet: 'WAL', origin: 'web' },
    { id: 'b', title: 'WAL checkpoint', url: 'https://sqlite.org/two', snippet: 'WAL checkpoint B', origin: 'web' },
    { id: 'c', title: 'WAL checkpoint', url: 'https://sqlite.org/three', snippet: 'WAL checkpoint C', origin: 'web' },
    { id: 'other', title: 'WAL checkpoint details', url: 'https://docs.example.org/wal', snippet: 'WAL checkpoint D', origin: 'web' }
  ]
  const ranked = rankResearchSources(sources, 'WAL checkpoint', 3)
  assert.ok(ranked.some(source => source.id === 'other'))
  assert.ok(!ranked.some(source => source.id === 'duplicate'))
  const scoped = await searchWebForAi('WAL site:sqlite.org', new AbortController().signal, {
    searxngUrl: 'https://search.example.org', fetchFn: async () => new Response(JSON.stringify({ results: [
      { title: 'WAL', url: 'https://sqlite.org/wal', content: 'checkpoint' },
      { title: 'WAL', url: 'https://unrelated.example.org/wal', content: 'checkpoint' }
    ] }), { headers: { 'content-type': 'application/json' } })
  })
  assert.equal(scoped.length, 1)
  assert.equal(new URL(scoped[0].url!).hostname, 'sqlite.org')
})

test('reader selects late relevant evidence under small budgets and preserves headings and numbers', async () => {
  const article = `<main><h1>WAL</h1><p>${'Conteúdo introdutório sem relação. '.repeat(1500)}</p><h2>Checkpoint</h2><p>O checkpoint remove registros WAL após consolidar páginas. MARCADOR_FINAL_CHECKPOINT 42.</p></main>`
  const excerpt = await fetchReadablePageExcerpt('https://sqlite.org/wal', new AbortController().signal,
    async () => new Response(article, { headers: { 'content-type': 'text/html' } }), 500, 'checkpoint')
  assert.match(excerpt!, /MARCADOR_FINAL_CHECKPOINT/)
  assert.match(excerpt!, /42/)
  assert.ok(excerpt!.length <= 500)
  const bounded = await fetchReadablePageExcerpt('https://example.org/large', new AbortController().signal,
    async () => new Response(`<main><p>Checkpoint EVIDENCIA_ANTES_DO_LIMITE. ${'Explicação útil. '.repeat(60000)}</p></main>`, { headers: { 'content-type': 'text/html' } }), 600, 'checkpoint')
  assert.match(bounded!, /EVIDENCIA_ANTES_DO_LIMITE/)
  const nearEnd = 'Assunto secundário. '.repeat(30) + 'checkpoint CRITICO'
  assert.match(relevantPagePassages(nearEnd, 'checkpoint', 150), /checkpoint/)
  const fitted = fitResearchContext(Array.from({ length: 6 }, (_, i) => ({ id: String(i), title: 'Fonte', url: `https://example.org/${i}`, snippet: excerpt!.repeat(10), origin: 'web' as const })), 2600, 'checkpoint')
  assert.ok(fitted.length >= 2)
  assert.ok(fitted.reduce((sum, source) => sum + source.snippet.length + source.title.length + source.url!.length + 180, 0) <= 2600)
})

test('reader blocks private destinations and redirects before requesting them, and propagates cancellation', async () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '100.64.0.1', '169.254.169.254', '192.168.1.1', '::1', '::ffff:127.0.0.1', 'fe80::1']) assert.equal(isPublicAddress(address), false)
  assert.equal(isSafePublicUrl('http://user:secret@example.org'), false)
  const requested: string[] = []
  const page = await fetchPublicPage('https://example.org/start', new AbortController().signal, async url => {
    requested.push(String(url)); return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8787/api/pages' } })
  })
  assert.equal(page, null)
  assert.deepEqual(requested, ['https://example.org/start'])
  const controller = new AbortController(); controller.abort(new Error('cancel-fixture'))
  await assert.rejects(fetchReadablePageExcerpt('https://example.org', controller.signal, async () => new Response('ignored')), /cancel-fixture/)
})

test('local quick and deep research deliver read evidence to the model with truthful coverage and unchanged model settings', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cathub-research-quality-'))
  let captured: any
  const upstream = createServer(async (req, res) => {
    if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'fixture:research', size: 1 }] })); return }
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk))
    captured = JSON.parse(Buffer.concat(chunks).toString())
    res.setHeader('content-type', 'application/x-ndjson')
    res.end(JSON.stringify({ message: { content: 'A resposta usa o checkpoint documentado [SQLite](https://sqlite.org/wal).' }, done: true }) + '\n')
  })
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening')
  const address = upstream.address(); assert.ok(address && typeof address !== 'string')
  const endpoint = `http://127.0.0.1:${address.port}`
  Object.assign(process.env, { DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'), CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', CATSTUDY_AI_ENDPOINTS: endpoint })
  const { createApp } = await import('./app.js')
  const { db, closeDb } = await import('./persistence/connection.js')
  const service = await import('./modules/ai/service.js')
  createApp()
  const uid = (db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string }).id
  let pageReads = 0
  const fixtureFetch: typeof fetch = async url => {
    if (String(url).startsWith('https://search.example.org')) return new Response(JSON.stringify({ results: [
      { title: 'SQLite WAL checkpoint', url: 'https://sqlite.org/wal', content: 'Resumo curto sem evidência.' },
      { title: 'Explicação de checkpoint', url: 'https://docs.example.org/wal', content: 'Outro resumo curto.' }
    ] }), { headers: { 'content-type': 'application/json' } })
    pageReads++
    return new Response(`<main><h1>WAL</h1><p>${'Introdução irrelevante. '.repeat(100)}</p><p>Checkpoint: EVIDENCIA_REAL_DA_PAGINA. O banco consolida as páginas modificadas no arquivo WAL. ${'Explicação do checkpoint. '.repeat(20)}</p></main>`, { headers: { 'content-type': 'text/html' } })
  }
  try {
    service.configure(uid, { mode: 'LOCAL_SERVER', endpoint, model: 'fixture:research', consent: true, historyEnabled: false })
    service.saveProfile(uid, { model: 'fixture:research', ...defaultModelProfile(), numCtx: 8192, numPredict: 2048 })
    for (const deepResearch of [false, true]) {
      const operation = service.start(uid, { requestId: randomUUID(), action: 'chat', selection: '', language: 'português', useWebSearch: true, deepResearch,
        messages: [{ role: 'user', content: 'Como funciona o checkpoint WAL?' }] }, { searxngUrl: 'https://search.example.org', fetchFn: fixtureFetch })
      const events = []; for await (const event of operation.output) events.push(event)
      assert.ok(pageReads >= 2)
      const sent = captured.messages as Array<{ role: string; content: string }>
      assert.match(sent.at(-1)!.content, /EVIDENCIA_REAL_DA_PAGINA/)
      assert.match(sent.at(-1)!.content, /trechos extraídos da página/)
      assert.ok(sent.findIndex(message => message.content === 'Como funciona o checkpoint WAL?') < sent.length - 1)
      assert.equal(captured.options.num_ctx, 8192)
      assert.ok(events.some(event => event.type === 'sources' && event.sources.every(source => source.web?.readStatus === 'page')))
    }
    const noResults = service.start(uid, { requestId: randomUUID(), action: 'chat', selection: '', language: 'português', useWebSearch: true, messages: [{ role: 'user', content: 'Sem resultados' }] },
      { fetchFn: async () => new Response('{}', { headers: { 'content-type': 'application/json' } }) })
    let answer = ''; for await (const event of noResults.output) if (event.type === 'token') answer += event.text
    assert.match(answer, /não encontrou fontes web utilizáveis/)
    const prompt = buildProviderMessages({ requestId: randomUUID(), messages: [{ role: 'user', content: 'Pergunta' }], action: 'chat', selection: '', language: 'português' }, { profile: defaultModelProfile(), sources: [], localResearch: true })
    assert.match(prompt.at(-1)!.content, /não forneceu evidências/)
  } finally {
    closeDb(); upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve()))
    rmSync(directory, { recursive: true, force: true })
  }
})

test('ranking deduplicates www/tracking, matches whole words/phrases, decodes HTML entities, falls back from short article, and flags unverified links', () => {
  assert.equal(
    normalizedResearchUrl('https://www.example.org/docs/guide/?ref=home&si=abc&a=1#sec'),
    normalizedResearchUrl('https://example.org/docs/guide?a=1')
  )
  const sources: ChatSource[] = [
    { id: '1', title: 'Resolução de problemas', url: 'https://a.example.org/1', snippet: 'Guia sobre resolução', origin: 'web' },
    { id: '2', title: 'Energia do sol na Terra', url: 'https://b.example.org/2', snippet: 'Radiação do sol', origin: 'web' },
    { id: '3', title: 'Duplicado www', url: 'https://www.b.example.org/2?ref=x', snippet: 'Radiação do sol', origin: 'web' }
  ]
  const ranked = rankResearchSources(sources, 'sol', 5)
  assert.equal(ranked.length, 2)
  assert.equal(ranked[0].id, '2')

  const html = `<html><body><article><p>Card curto</p></article><main><h1>Guia &#8212; Teste &mdash; A&#x00E7;&#x00E3;o</h1><p>${'Conteúdo principal completo com detalhes importantes. '.repeat(12)}</p></main></body></html>`
  const extracted = extractReadableTextFromHtml(html, 1000)
  assert.match(extracted, /Guia — Teste — Ação/)
  assert.match(extracted, /Conteúdo principal completo/)

  const check = verifyWebResearchLinks(
    'Veja [Fonte real](https://www.b.example.org/2) e [Fonte inventada](https://fake.example.org/nope).',
    sources
  )
  assert.deepEqual(check.unverifiedUrls, ['https://fake.example.org/nope'])
})
