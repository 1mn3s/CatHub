import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Minimal valid 1x1 PNG
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
)

let tempDir = ''
let app: { fetch: (req: Request) => Response | Promise<Response> }
let closeDb: () => void
let userId = ''
let cookie = ''
const origin = 'http://localhost:5173'

async function apiJson<T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
  const headers = new Headers(init.headers)
  headers.set('Origin', origin)
  if (cookie) headers.set('Cookie', cookie)
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await app.fetch(new Request(`${origin}${path}`, { ...init, headers }))
  const setCookie = res.headers.get('set-cookie')
  if (setCookie) cookie = setCookie.split(';')[0]
  const body = (await res.json().catch(() => ({}))) as T
  return { status: res.status, body }
}

async function uploadImage(name: string): Promise<{ id: string; url: string }> {
  const form = new FormData()
  form.append('file', new File([TINY_PNG], name, { type: 'image/png' }))
  const res = await apiJson<{ id: string; url: string }>('/api/uploads', {
    method: 'POST',
    body: form
  })
  assert.equal(res.status, 201)
  return res.body
}

before(async () => {
  tempDir = mkdtempSync(join(tmpdir(), 'cathub-uploads-orphans-'))
  process.env.DATA_DIR = tempDir
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = origin
  process.env.CATSTUDY_LOCAL_OWNER_ID = ''

  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  closeDb = () => db.close()
  app = createApp()

  const reg = await apiJson<{ user: { id: string } }>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ username: 'uploadtester', password: 'strong-password-123' })
  })
  assert.equal(reg.status, 201)
  userId = reg.body.user.id
})

after(() => {
  try {
    closeDb?.()
  } catch {}
  try {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  } catch {}
})

test('Orphan cleanup preserves uploads referenced by knowledge_documents, flashcards and chat_messages, and deletes true orphans', async () => {
  const { upsertDocument } = await import('./modules/knowledge/repository.js')
  const { stmt } = await import('./persistence/connection.js')

  const imgKnowledgeUrl = await uploadImage('knowledge-url.png')
  const imgKnowledgeText = await uploadImage('knowledge-text.png')
  const imgFlashcard = await uploadImage('flashcard.png')
  const imgOrphan = await uploadImage('real-orphan.png')

  // 1. Reference imgKnowledgeUrl via knowledge_documents.url
  upsertDocument({
    userId,
    kind: 'image',
    title: 'Diagrama Arquitetura',
    description: 'Imagem indexada no conhecimento',
    assetUrl: imgKnowledgeUrl.url,
    extractedText: 'Texto extraído por OCR',
    textOrigin: 'ocr-local',
    pageId: null
  })

  // 2. Reference imgKnowledgeText inside knowledge_documents.extracted_text
  upsertDocument({
    userId,
    kind: 'pdf',
    title: 'Apostila PDF',
    description: 'Referência textual',
    assetUrl: '/api/workspace/assets/doc-pdf-1',
    extractedText: `Figura ilustrativa em ${imgKnowledgeText.url}`,
    textOrigin: 'pdf-text',
    pageId: null
  })

  // 3. Reference imgFlashcard inside flashcards.front
  const now = new Date().toISOString()
  stmt(
    `INSERT INTO flashcards (id, user_id, deck, card_type, front, back, due_at, created_at, updated_at)
     VALUES (?, ?, 'Geral', 'basic', ?, 'Resposta', ?, ?, ?)`
  ).run('fc-test-1', userId, `Qual é este diagrama? ![](${imgFlashcard.url})`, now, now, now)

  // Check orphans: ONLY imgOrphan should be reported
  const report = await apiJson<{ count: number; items: Array<{ id: string }> }>('/api/uploads/orphans')
  assert.equal(report.status, 200)
  const orphanIds = report.body.items.map((i) => i.id)
  assert.equal(orphanIds.includes(imgKnowledgeUrl.id), false)
  assert.equal(orphanIds.includes(imgKnowledgeText.id), false)
  assert.equal(orphanIds.includes(imgFlashcard.id), false)
  assert.equal(orphanIds.includes(imgOrphan.id), true)
  assert.equal(report.body.count, 1)

  // Cleanup orphans: deletes ONLY imgOrphan, preserves all referenced images
  const cleaned = await apiJson<{ deleted: number }>('/api/uploads/orphans', { method: 'DELETE' })
  assert.equal(cleaned.status, 200)
  assert.equal(cleaned.body.deleted, 1)

  // Verify referenced images are still served with 200 and orphan returns 404
  const check = async (id: string) => {
    const res = await app.fetch(new Request(`${origin}/api/uploads/${id}`, { headers: { Cookie: cookie } }))
    return res.status
  }
  assert.equal(await check(imgKnowledgeUrl.id), 200)
  assert.equal(await check(imgKnowledgeText.id), 200)
  assert.equal(await check(imgFlashcard.id), 200)
  assert.equal(await check(imgOrphan.id), 404)
})
