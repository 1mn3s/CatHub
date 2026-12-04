import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

test('complete OCR books can be created, edited, reopened, searched, exported and indexed', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cathub-large-text-'))
  Object.assign(process.env, {
    DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'),
    CATSTUDY_MODE: 'AUTHENTICATED', CATSTUDY_LOCAL_OWNER_ID: '',
    PUBLIC_ORIGIN: 'http://localhost:5173'
  })
  const { createApp } = await import('./app.js')
  const { closeDb } = await import('./persistence/connection.js')
  const { isUnlimitedLibraryWrite } = await import('./http/middleware.js')
  const app = createApp()
  let cookie = ''
  const request = (path: string, method = 'GET', body?: unknown) => app.request('/api' + path, {
    method, headers: { cookie, origin: 'http://localhost:5173', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
  try {
    const setup = await request('/auth/setup', 'POST', { username: 'ocr-reader', password: 'ocr-reader-password' })
    assert.equal(setup.status, 201)
    cookie = setup.headers.get('set-cookie')!.split(';')[0]
    const text = 'Conteúdo integral de um livro antigo digitalizado por OCR. '.repeat(100000) + ' FIMDOOCRCOMPLETO'
    const created = await request('/pages', 'POST', {
      title: 'Livro completo', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }
    })
    assert.equal(created.status, 201)
    const original = (await created.json() as { page: { id: string; plainText: string } }).page
    assert.equal(original.plainText, text)
    const content = Array.from({ length: 16000 }, (_, i) => ({
      type: 'paragraph', content: [{ type: 'text', text: `Linha ${i}: ${'versículo '.repeat(30)}` }]
    }))
    content.push({ type: 'paragraph', content: [{ type: 'text', text: 'ULTIMOVERSICULOPRESERVADO' }] })
    const edited = await request(`/pages/${original.id}`, 'PATCH', { content: { type: 'doc', content } })
    assert.equal(edited.status, 200)
    const reopened = await request(`/pages/${original.id}`)
    const saved = (await reopened.json() as { page: { content: { content: unknown[] }; plainText: string } }).page
    assert.deepEqual(saved.content.content, content)
    assert.ok(saved.plainText.endsWith('ULTIMOVERSICULOPRESERVADO'))
    const search = await request('/pages?search=ULTIMOVERSICULOPRESERVADO')
    assert.ok((await search.json() as { pages: { id: string }[] }).pages.some(page => page.id === original.id))
    const exported = await request(`/pages/${original.id}/markdown`)
    assert.ok((await exported.text()).includes('ULTIMOVERSICULOPRESERVADO'))
    const indexed = await request('/knowledge/documents', 'POST', {
      title: 'Livro completo OCR', kind: 'book', textOrigin: 'ocr-local', extractedText: text
    })
    assert.equal(indexed.status, 201)
    const document = (await indexed.json() as { document: { id: string; extractedText: string } }).document
    assert.equal(document.extractedText, text)
    const detail = await request(`/knowledge/documents/${document.id}`)
    assert.equal((await detail.json() as { document: { extractedText: string } }).document.extractedText, text)
    const another = await request('/knowledge/documents', 'POST', {
      title: 'Livro completo OCR', kind: 'book', extractedText: text + ' OUTRO_FINAL'
    })
    assert.equal(another.status, 201)
    assert.notEqual((await another.json() as { document: { id: string } }).document.id, document.id)
    assert.equal(isUnlimitedLibraryWrite('POST', '/api/pages'), true)
    assert.equal(isUnlimitedLibraryWrite('PATCH', `/api/pages/${original.id}`), true)
    assert.equal(isUnlimitedLibraryWrite('POST', '/api/knowledge/documents'), true)
    const invalid = await request(`/pages/${original.id}`, 'PATCH', { content: { type: 'doc', content: [{ type: 'script' }] } })
    assert.equal(invalid.status, 400)
  } finally {
    closeDb()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-large-text-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
