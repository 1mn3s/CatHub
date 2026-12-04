import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { documentSource, retrievalQuery, scanDocument } from './modules/ai/document-retrieval.js'

test('retrieval searches late OCR pages, accents, topic variations and follow-up questions', () => {
  const query = retrievalQuery([
    { role: 'user', content: 'Analise todas as partes dessa bíblia sobre a cuxificação' },
    { role: 'assistant', content: 'Resposta anterior' },
    { role: 'user', content: 'coloque todos os lugares que aparece no livro' }
  ])
  assert.match(query, /cuxificação/)
  const text = 'Introdução sem o tema. '.repeat(100000) +
    '\n--- Página 332 ---\nMateus 27:35 E, havendo-o crucificado, repartiram suas vestes.\n' +
    'Separação. '.repeat(200) + '\n--- Página 700 ---\nJoão 19:17 Levando ele às costas a sua cruz.\n'
  const source = documentSource({ id: 'book', title: 'Bíblia OCR', text }, query, 5000, 'attached')
  assert.match(source.snippet, /crucificado/)
  assert.match(source.snippet, /sua cruz/)
  assert.deepEqual(source.retrieval?.matchedPages, [332, 700])
  assert.equal(source.retrieval?.searchedCharacters, text.length)
  assert.match(source.snippet, /Mateus 27:35/)
  assert.equal(source.retrieval?.incomplete, false)
})

test('retrieval reports context omissions and never invents pages for unpaginated text', () => {
  const text = Array.from({ length: 40 }, (_, i) => `Trecho ${i}: crucificação. ${'Contexto do livro. '.repeat(90)}`).join('\n')
  const source = documentSource({ id: 'book', title: 'Texto', text }, 'crucificação', 1200, 'attached')
  assert.equal(source.retrieval?.occurrences, 40)
  assert.equal(source.retrieval?.pageNumbersAvailable, false)
  assert.deepEqual(source.retrieval?.matchedPages, [])
  assert.equal(source.retrieval?.incomplete, true)
  assert.ok(source.retrieval!.includedPassages < source.retrieval!.totalPassages)
  assert.match(source.snippet, /Página não registrada/)
  assert.equal(scanDocument(text, 'termoquenãoexiste').hits.length, 0)
})

test('specific crucifixion passages outrank early generic references to Jesus', () => {
  const text = 'Jesus ensinava nesta cidade. '.repeat(3000) + '\n--- Página 900 ---\nMateus 27:35 Jesus foi crucificado.'
  const source = documentSource({ id: 'book', title: 'Bíblia', text }, 'crucificação de Jesus', 1400, 'attached')
  assert.match(source.snippet, /foi crucificado/)
  assert.match(source.snippet, /Página 900/)
  assert.equal(source.retrieval?.incomplete, true)
})

test('short excerpts retain the actual match and do not cross PDF page boundaries', () => {
  const text = '--- Página 1 ---\nESTA_PASSAGEM_E_DA_PAGINA_ANTERIOR\n--- Página 2 ---\nMateus 27:35 Jesus foi crucificado.\n--- Página 3 ---\nESTA_PASSAGEM_E_DA_PAGINA_SEGUINTE'
  const source = documentSource({ id: 'book', title: 'Livro', text }, 'crucificação', 190, 'attached')
  assert.match(source.snippet, /crucificado/)
  assert.doesNotMatch(source.snippet, /PASSAGEM_E_DA_PAGINA_(?:ANTERIOR|SEGUINTE)/)
  const longLine = 'Contexto irrelevante. '.repeat(200) + 'crucificado' + ' Contexto seguinte.'.repeat(50)
  const short = documentSource({ id: 'book', title: 'Livro', text: longLine }, 'crucificação', 190, 'attached')
  assert.match(short.snippet, /crucificado/)
  assert.ok(short.snippet.length <= 190)
})

test('the model receives linked OCR evidence, locations and a complete occurrence report, respecting locks', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cathub-ocr-retrieval-'))
  let captured: { messages?: Array<{ content: string }> } = {}
  const upstream = createServer(async (req, res) => {
    if (req.url === '/api/tags') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ models: [{ name: 'qwen3:8b', size: 1 }] })); return
    }
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    captured = JSON.parse(Buffer.concat(chunks).toString())
    res.setHeader('content-type', 'application/x-ndjson')
    res.end(JSON.stringify({ message: { content: 'Trechos localizados nas páginas fornecidas.' }, done: true }) + '\n')
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  const address = upstream.address()
  assert.ok(address && typeof address !== 'string')
  const endpoint = `http://127.0.0.1:${address.port}`
  Object.assign(process.env, {
    DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'),
    CATSTUDY_MODE: 'AUTHENTICATED', CATSTUDY_LOCAL_OWNER_ID: '',
    PUBLIC_ORIGIN: 'http://localhost:5173', CATSTUDY_AI_ENDPOINTS: endpoint
  })
  const { createApp } = await import('./app.js')
  const { closeDb, db } = await import('./persistence/connection.js')
  const repo = await import('./modules/ai/repository.js')
  const app = createApp()
  let cookie = ''
  const request = (path: string, method = 'GET', body?: unknown) => app.request('/api' + path, {
    method, headers: { cookie, origin: 'http://localhost:5173', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
  try {
    const setup = await request('/auth/setup', 'POST', { username: 'reader', password: 'reader-password' })
    cookie = setup.headers.get('set-cookie')!.split(';')[0]
    const { user } = await setup.json() as { user: { id: string } }
    const href = '/api/workspace/assets/' + randomUUID()
    const created = await request('/pages', 'POST', {
      title: 'Biblia.pdf', content: { type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: '83800_por.pdf', marks: [{ type: 'link', attrs: { href } }] }
      ] }] }
    })
    const { page } = await created.json() as { page: { id: string } }
    const text = 'Apresentação. '.repeat(50000) + '\n--- Página 332 ---\nMateus 27:35 E, havendo-o crucificado, repartiram suas vestes.\n' +
      'Introdução de outra seção. '.repeat(5000) + '\n--- Página 700 ---\nJoão 19:17 Levando ele às costas a sua cruz.\n'
    const indexed = await request('/knowledge/documents', 'POST', { kind: 'pdf', title: '83800_por', assetUrl: href, extractedText: text })
    assert.equal(indexed.status, 201)
    const { document } = await indexed.json() as { document: { id: string } }
    assert.equal((await request('/ai/settings', 'PUT', {
      mode: 'LOCAL_SERVER', endpoint, model: 'qwen3:8b', consent: true, historyEnabled: false
    })).status, 200)
    const response = await request('/ai/chat', 'POST', {
      requestId: randomUUID(), action: 'chat', sourcePageIds: [page.id], useLibraryRag: false,
      messages: [{ role: 'user', content: 'analise todas as partes da bíblia sobre a crucificação' }]
    })
    assert.equal(response.status, 200)
    const stream = await response.text()
    assert.match(stream, /crucificado/)
    const payload = JSON.stringify(captured)
    assert.match(payload, /crucificado/)
    assert.match(payload, /Página 332/)
    assert.match(payload, /Página 700/)
    assert.match(payload, /occurrencesUrl/)
    assert.match(payload, /não afirme listar tudo/)
    const sources = repo.readPagesForContext(user.id, [page.id], 5000, 'crucificação')
    assert.equal(sources.length, 1)
    assert.equal(sources[0].id, document.id)
    assert.equal(sources[0].pageId, page.id)
    assert.deepEqual(repo.readPagesForContext(user.id, [page.id], 0, 'crucificação'), [])
    assert.deepEqual(repo.readPagesForContext('another-user', [page.id]), [])
    assert.equal(repo.readRetrievalDocument('another-user', document.id), undefined)
    const report = await request(`/ai/sources/${document.id}/occurrences?query=crucifica%C3%A7%C3%A3o`)
    assert.equal(report.status, 200)
    assert.match(await report.text(), /Página 700/)
    db.prepare('UPDATE knowledge_documents SET sha256=? WHERE id=?').run('legacy-prefix-hash', document.id)
    const reindexed = await request('/knowledge/documents', 'POST', { kind: 'pdf', title: '83800_por', assetUrl: href, extractedText: text })
    assert.equal((await reindexed.json() as { document: { id: string } }).document.id, document.id)
    const generic = await request('/pages', 'POST', { title: 'Menções genéricas', content: {
      type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Jesus ensinava. '.repeat(3000) }] }]
    } })
    const genericId = (await generic.json() as { page: { id: string } }).page.id
    const ranked = repo.readPagesForContext(user.id, [genericId, page.id], 600, 'crucificação de Jesus')
    assert.equal(ranked[0].id, document.id)
    assert.match(ranked[0].snippet, /crucificado/)
    assert.equal(repo.searchNotesForRag(user.id, 'crucificação de Jesus', new Set(), 1)[0].id, document.id)
    await request(`/pages/${page.id}`, 'PATCH', { content: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Anotação curta importante sobre o material.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '83800_por.pdf', marks: [{ type: 'link', attrs: { href } }] }] }
    ] } })
    assert.ok(repo.readContextDocuments(user.id, [page.id]).some(doc => doc.text.includes('Anotação curta importante')))
    await request(`/pages/${page.id}/password`, 'POST', { password: 'folder-password' })
    await request(`/pages/${page.id}/lock-session`, 'POST')
    assert.equal((await request(`/ai/sources/${document.id}/occurrences?query=cruz`)).status, 404)
    assert.equal((await request(`/ai/sources/${page.id}/occurrences?query=cruz`)).status, 404)
  } finally {
    closeDb()
    upstream.closeAllConnections()
    await new Promise<void>(resolve => upstream.close(() => resolve()))
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-ocr-retrieval-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
