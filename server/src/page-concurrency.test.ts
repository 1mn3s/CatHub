import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const origin = 'http://localhost:5173'
const dir = mkdtempSync(join(tmpdir(), 'lm-page-concurrency-'))
process.env.DATA_DIR = dir
process.env.PUBLIC_ORIGIN = origin
process.env.CATSTUDY_MODE = 'AUTHENTICATED'
process.env.CATSTUDY_LOCAL_OWNER_ID = ''
process.env.NODE_ENV = 'test'

const { createApp } = await import('./app.js')
const { closeDb } = await import('./persistence/connection.js')
const app = createApp()

let cookie = ''

async function req(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Origin', origin)
  if (cookie) headers.set('cookie', cookie)
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json')
  return app.request(`${origin}/api${path}`, { ...init, headers })
}

const docWithText = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
})

describe('Page optimistic concurrency control (version / ETag)', () => {
  before(async () => {
    const res = await req('/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username: 'concurrencytester', password: 'strong-password-123' })
    })
    assert.equal(res.status, 201)
    cookie = (res.headers.get('set-cookie') || '').split(';')[0]
  })

  after(() => {
    closeDb()
    rmSync(dir, { recursive: true, force: true })
  })

  it('detects stale expectedVersion edits with 409 Conflict and returns serverPage', async () => {
    const createdRes = await req('/pages', {
      method: 'POST',
      body: JSON.stringify({ title: 'Nota Concorrente', content: docWithText('Inicial') })
    })
    assert.equal(createdRes.status, 201)
    assert.equal(createdRes.headers.get('etag'), '"v1"')
    const created = (await createdRes.json()) as { page: { id: string; version: number } }
    assert.equal(created.page.version, 1)

    const getRes = await req(`/pages/${created.page.id}`)
    assert.equal(getRes.status, 200)
    assert.equal(getRes.headers.get('etag'), '"v1"')

    // Tab A saves based on v1 -> succeeds and bumps to v2
    const tabARes = await req(`/pages/${created.page.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        title: 'Nota da Aba A',
        content: docWithText('Conteudo da Aba A'),
        expectedVersion: 1
      })
    })
    assert.equal(tabARes.status, 200)
    assert.equal(tabARes.headers.get('etag'), '"v2"')
    const tabAData = (await tabARes.json()) as { page: { version: number; plainText: string } }
    assert.equal(tabAData.page.version, 2)
    assert.equal(tabAData.page.plainText, 'Conteudo da Aba A')

    // Tab B tries to save based on stale v1 -> rejected with 409 and latest serverPage
    const tabBRes = await req(`/pages/${created.page.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        title: 'Nota da Aba B',
        content: docWithText('Conteudo da Aba B'),
        expectedVersion: 1
      })
    })
    assert.equal(tabBRes.status, 409)
    const conflict = (await tabBRes.json()) as {
      code: string
      expectedVersion: number
      currentVersion: number
      serverPage: { id: string; title: string; plainText: string; version: number }
    }
    assert.equal(conflict.code, 'PAGE_CONFLICT')
    assert.equal(conflict.expectedVersion, 1)
    assert.equal(conflict.currentVersion, 2)
    assert.equal(conflict.serverPage.title, 'Nota da Aba A')
    assert.equal(conflict.serverPage.plainText, 'Conteudo da Aba A')
    assert.equal(conflict.serverPage.version, 2)

    // Verify server still holds Tab A's content untouched
    const verifyRes = await req(`/pages/${created.page.id}`)
    const verifyData = (await verifyRes.json()) as { page: { title: string; plainText: string; version: number } }
    assert.equal(verifyData.page.title, 'Nota da Aba A')
    assert.equal(verifyData.page.plainText, 'Conteudo da Aba A')
    assert.equal(verifyData.page.version, 2)

    // Tab B resolves by retrying with currentVersion (2) -> succeeds and bumps to v3
    const retryRes = await req(`/pages/${created.page.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        title: 'Nota da Aba B (resolvida)',
        content: docWithText('Conteudo da Aba B'),
        expectedVersion: 2
      })
    })
    assert.equal(retryRes.status, 200)
    assert.equal(retryRes.headers.get('etag'), '"v3"')
    const retryData = (await retryRes.json()) as { page: { version: number; title: string } }
    assert.equal(retryData.page.version, 3)
    assert.equal(retryData.page.title, 'Nota da Aba B (resolvida)')
  })

  it('supports If-Match ETag header and rejects invalid version inputs', async () => {
    const createdRes = await req('/pages', {
      method: 'POST',
      body: JSON.stringify({ title: 'Nota ETag', content: docWithText('Base') })
    })
    const { page } = (await createdRes.json()) as { page: { id: string; version: number } }

    const okRes = await req(`/pages/${page.id}`, {
      method: 'PATCH',
      headers: { 'If-Match': '"v1"' },
      body: JSON.stringify({ content: docWithText('Atualizada com ETag') })
    })
    assert.equal(okRes.status, 200)
    assert.equal(okRes.headers.get('etag'), '"v2"')

    const staleRes = await req(`/pages/${page.id}`, {
      method: 'PATCH',
      headers: { 'If-Match': 'W/"v1"' },
      body: JSON.stringify({ content: docWithText('Antiga') })
    })
    assert.equal(staleRes.status, 409)

    const badVersion = await req(`/pages/${page.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: 'X', expectedVersion: 0 })
    })
    assert.equal(badVersion.status, 400)

    const badIfMatch = await req(`/pages/${page.id}`, {
      method: 'PATCH',
      headers: { 'If-Match': 'not-a-version' },
      body: JSON.stringify({ title: 'X' })
    })
    assert.equal(badIfMatch.status, 400)
  })
})
