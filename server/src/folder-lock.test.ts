import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let tempDir = ''
let app: { fetch: (req: Request) => Response | Promise<Response> }
let clearUnlockedFolders: (uid?: string) => void
let getPage: (id: string, uid: string) => { content_json: string } | undefined
let closeDb: () => void

const origin = 'http://localhost:5173'
let cookie = ''
let userId = ''

async function api<T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
  const headers = new Headers(init.headers)
  headers.set('Origin', origin)
  if (cookie) headers.set('Cookie', cookie)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const res = await app.fetch(new Request(`${origin}${path}`, { ...init, headers }))
  const setCookie = res.headers.get('set-cookie')
  if (setCookie) cookie = setCookie.split(';')[0]
  const body = (await res.json().catch(() => ({}))) as T
  return { status: res.status, body }
}

before(async () => {
  tempDir = mkdtempSync(join(tmpdir(), 'cathub-folder-lock-'))
  process.env.DATA_DIR = tempDir
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = origin
  process.env.CATSTUDY_LOCAL_OWNER_ID = ''

  const { createApp } = await import('./app.js')
  const lockMod = await import('./modules/library/folder-lock.js')
  const repoMod = await import('./modules/library/repository.js')
  const { db } = await import('./persistence/connection.js')
  clearUnlockedFolders = lockMod.clearUnlockedFolders
  getPage = repoMod.getPage
  closeDb = () => db.close()
  app = createApp()

  const reg = await api<{ user: { id: string } }>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ username: 'locktester', password: 'strong-password-123' })
  })
  assert.equal(reg.status, 201)
  userId = reg.body.user.id
})

after(() => {
  clearUnlockedFolders?.()
  try {
    closeDb?.()
  } catch {}
  try {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  } catch {}
})

test('Folder password locks folder & descendants, preserves lock across edits and sync to another device', async () => {
  // 1. Create folder and a secret note inside it
  const folderRes = await api<{ page: { id: string } }>('/api/pages', {
    method: 'POST',
    body: JSON.stringify({ title: 'Cofre Pessoal' })
  })
  assert.equal(folderRes.status, 201)
  const folderId = folderRes.body.page.id

  const childRes = await api<{ page: { id: string } }>('/api/pages', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Senha do Banco',
      parentId: folderId,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Segredo ultra confidencial' }] }]
      }
    })
  })
  assert.equal(childRes.status, 201)
  const childId = childRes.body.page.id

  // 2. Set password on folder
  const setRes = await api<{ ok: boolean; locked: boolean; unlocked: boolean }>(`/api/pages/${folderId}/password`, {
    method: 'POST',
    body: JSON.stringify({ password: 'minha-senha-secreta' })
  })
  assert.equal(setRes.status, 200)
  assert.equal(setRes.body.locked, true)
  assert.equal(setRes.body.unlocked, true)

  // Verify raw content_json contains scrypt-v1 hash (so sync carries it to other devices)
  const rawRow = getPage(folderId, userId)
  assert.ok(rawRow?.content_json.includes('"scrypt-v1"'))

  // Verify API response NEVER leaks folderLock hash/salt
  const openWhileUnlocked = await api<{ page: { content: { attrs?: Record<string, unknown> }; locked: boolean } }>(
    `/api/pages/${folderId}`
  )
  assert.equal(openWhileUnlocked.status, 200)
  assert.equal(openWhileUnlocked.body.page.locked, true)
  assert.equal(openWhileUnlocked.body.page.content.attrs?.folderLock, undefined)

  // Verify editing the folder title/content does NOT strip the password lock
  const editRes = await api<{ page: { title: string; locked: boolean } }>(`/api/pages/${folderId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      title: 'Cofre Pessoal Editado',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Capa' }] }] }
    })
  })
  assert.equal(editRes.status, 200)
  assert.equal(editRes.body.page.locked, true)

  // 3. Simulate opening on another synced device (no unlocked folders in memory)
  clearUnlockedFolders()

  // Listing masks preview of child inside locked folder and reports locked=true, unlocked=false
  const listRes = await api<{ pages: Array<{ id: string; locked?: boolean; unlocked?: boolean; preview: string }> }>(
    '/api/pages'
  )
  assert.equal(listRes.status, 200)
  const listedFolder = listRes.body.pages.find((p) => p.id === folderId)
  const listedChild = listRes.body.pages.find((p) => p.id === childId)
  assert.equal(listedFolder?.locked, true)
  assert.equal(listedFolder?.unlocked, false)
  assert.equal(listedChild?.preview, '')

  // Search does NOT return locked notes
  const searchRes = await api<{ pages: Array<{ id: string }> }>('/api/pages?search=confidencial')
  assert.equal(searchRes.status, 200)
  assert.equal(searchRes.body.pages.some((p) => p.id === childId), false)

  // Direct read/edit/delete of folder AND child note are blocked with 423 Locked
  const blockedFolder = await api<{ error: string; lockedFolderId: string }>(`/api/pages/${folderId}`)
  assert.equal(blockedFolder.status, 423)
  assert.equal(blockedFolder.body.lockedFolderId, folderId)

  const blockedChild = await api<{ error: string; lockedFolderId: string }>(`/api/pages/${childId}`)
  assert.equal(blockedChild.status, 423)
  assert.equal(blockedChild.body.lockedFolderId, folderId)

  const blockedDelete = await api<{ error: string }>(`/api/pages/${childId}`, { method: 'DELETE' })
  assert.equal(blockedDelete.status, 423)

  // 4. Wrong password fails with 403
  const badUnlock = await api<{ error: string }>(`/api/pages/${folderId}/unlock`, {
    method: 'POST',
    body: JSON.stringify({ password: 'senha-errada' })
  })
  assert.equal(badUnlock.status, 403)

  // 5. Right password unlocks folder and child note
  const goodUnlock = await api<{ unlocked: boolean }>(`/api/pages/${folderId}/unlock`, {
    method: 'POST',
    body: JSON.stringify({ password: 'minha-senha-secreta' })
  })
  assert.equal(goodUnlock.status, 200)
  assert.equal(goodUnlock.body.unlocked, true)

  const openedChild = await api<{ page: { title: string } }>(`/api/pages/${childId}`)
  assert.equal(openedChild.status, 200)
  assert.equal(openedChild.body.page.title, 'Senha do Banco')

  // 6. Re-lock session works
  const relock = await api<{ unlocked: boolean }>(`/api/pages/${folderId}/lock-session`, { method: 'POST' })
  assert.equal(relock.status, 200)
  assert.equal(relock.body.unlocked, false)
  assert.equal((await api(`/api/pages/${childId}`)).status, 423)

  // 7. Remove password requires current password
  const badRemove = await api(`/api/pages/${folderId}/password`, {
    method: 'DELETE',
    body: JSON.stringify({ currentPassword: 'errada' })
  })
  assert.equal(badRemove.status, 403)

  const goodRemove = await api<{ locked: boolean }>(`/api/pages/${folderId}/password`, {
    method: 'DELETE',
    body: JSON.stringify({ currentPassword: 'minha-senha-secreta' })
  })
  assert.equal(goodRemove.status, 200)
  assert.equal(goodRemove.body.locked, false)

  // Now accessible without password
  assert.equal((await api(`/api/pages/${childId}`)).status, 200)
})


test('Folder password cannot be bypassed via revisions, batch ops, duplicate, graph, markdown, AI context or backup', async () => {
  const aiRepo = await import('./modules/ai/repository.js')

  // Create folder + secret child note + create a revision while unlocked
  const folderRes = await api<{ page: { id: string } }>('/api/pages', {
    method: 'POST',
    body: JSON.stringify({ title: 'Pasta Ultra Secreta' })
  })
  assert.equal(folderRes.status, 201)
  const folderId = folderRes.body.page.id

  const childRes = await api<{ page: { id: string } }>('/api/pages', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Nota Confidencial',
      parentId: folderId,
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'SegredoXyz987 para testar contorno de bloqueio' }]
          }
        ]
      }
    })
  })
  assert.equal(childRes.status, 201)
  const childId = childRes.body.page.id

  // Create a revision on both folder and child BEFORE locking
  const childRevRes = await api<{ revision: { id: string } }>(`/api/pages/${childId}/revisions`, {
    method: 'POST'
  })
  assert.equal(childRevRes.status, 201)
  const childRevId = childRevRes.body.revision.id

  const folderRevRes = await api<{ revision: { id: string } }>(`/api/pages/${folderId}/revisions`, {
    method: 'POST'
  })
  assert.equal(folderRevRes.status, 201)
  const folderRevId = folderRevRes.body.revision.id

  // Set password on folder, then lock session
  const setRes = await api(`/api/pages/${folderId}/password`, {
    method: 'POST',
    body: JSON.stringify({ password: 'senha-forte-bypass' })
  })
  assert.equal(setRes.status, 200)
  clearUnlockedFolders()

  // 1. Direct read -> 423
  assert.equal((await api(`/api/pages/${childId}`)).status, 423)

  // 2. Revisions list, create, read, restore -> ALL 423
  assert.equal((await api(`/api/pages/${childId}/revisions`)).status, 423)
  assert.equal((await api(`/api/pages/${childId}/revisions`, { method: 'POST' })).status, 423)
  assert.equal((await api(`/api/pages/${childId}/revisions/${childRevId}`)).status, 423)
  assert.equal(
    (await api(`/api/pages/${childId}/revisions/${childRevId}/restore`, { method: 'POST' })).status,
    423
  )

  // 3. Batch move to root -> 423 (and child stays locked!)
  const batchMove = await api<{ error: string; lockedFolderId: string }>('/api/pages/batch', {
    method: 'POST',
    body: JSON.stringify({ action: 'move', ids: [childId], parentId: null })
  })
  assert.equal(batchMove.status, 423)
  assert.equal(batchMove.body.lockedFolderId, folderId)
  assert.equal((await api(`/api/pages/${childId}`)).status, 423)

  // 4. Batch delete, duplicate, pin -> ALL 423
  assert.equal(
    (
      await api('/api/pages/batch', {
        method: 'POST',
        body: JSON.stringify({ action: 'delete', ids: [childId] })
      })
    ).status,
    423
  )
  assert.equal(
    (
      await api('/api/pages/batch', {
        method: 'POST',
        body: JSON.stringify({ action: 'duplicate', ids: [childId] })
      })
    ).status,
    423
  )
  assert.equal(
    (
      await api('/api/pages/batch', {
        method: 'POST',
        body: JSON.stringify({ action: 'pin', ids: [childId] })
      })
    ).status,
    423
  )

  // 5. Direct duplicate -> 423
  assert.equal((await api(`/api/pages/${childId}/duplicate`, { method: 'POST' })).status, 423)
  assert.equal((await api(`/api/pages/${folderId}/duplicate`, { method: 'POST' })).status, 423)

  // 6. Creating a new page inside locked folder -> 423
  assert.equal(
    (
      await api('/api/pages', {
        method: 'POST',
        body: JSON.stringify({ title: 'Injetada', parentId: folderId })
      })
    ).status,
    423
  )

  // 7. Markdown export & backlinks -> 423
  assert.equal((await api(`/api/pages/${childId}/markdown`)).status, 423)
  assert.equal((await api(`/api/pages/${childId}/backlinks`)).status, 423)

  // 8. Knowledge graph excludes locked folder & child
  const graphRes = await api<{ nodes: Array<{ entityId: string }> }>('/api/graph')
  assert.equal(graphRes.status, 200)
  assert.equal(graphRes.body.nodes.some((n) => n.entityId === childId), false)
  assert.equal(graphRes.body.nodes.some((n) => n.entityId === folderId), false)

  // 9. AI context & RAG exclude locked child note
  const attachedSources = aiRepo.readPagesForContext(userId, [childId])
  assert.equal(attachedSources.length, 0)
  const ragSources = aiRepo.searchNotesForRag(userId, 'SegredoXyz987')
  assert.equal(ragSources.some((s) => s.id === childId), false)

  // 10. Backup JSON export blocked with 423 while any folder is locked
  const blockedBackup = await api<{ error: string; lockedFolderId: string }>('/api/backup')
  assert.equal(blockedBackup.status, 423)
  assert.equal(blockedBackup.body.lockedFolderId, folderId)

  // 11. Once unlocked, revisions, AI context, backup AND revision restore preserve folderLock
  assert.equal(
    (
      await api(`/api/pages/${folderId}/unlock`, {
        method: 'POST',
        body: JSON.stringify({ password: 'senha-forte-bypass' })
      })
    ).status,
    200
  )
  assert.equal((await api(`/api/pages/${childId}/revisions/${childRevId}`)).status, 200)
  const lockMod = await import('./modules/library/folder-lock.js')
  const activeToken = decodeURIComponent(cookie.split('=')[1] || '')
  lockMod.runWithFolderLockScope(lockMod.sessionScopeKey(activeToken), () => {
    assert.equal(aiRepo.readPagesForContext(userId, [childId]).length, 1)
  })
  assert.equal((await api('/api/backup')).status, 200)

  // Restoring pre-lock folder revision preserves folderLock
  const restoredFolder = await api<{ page: { locked: boolean } }>(
    `/api/pages/${folderId}/revisions/${folderRevId}/restore`,
    { method: 'POST' }
  )
  assert.equal(restoredFolder.status, 200)
  assert.equal(restoredFolder.body.page.locked, true)
  clearUnlockedFolders()
  assert.equal((await api(`/api/pages/${childId}`)).status, 423)
})


test('Folder unlock lifecycle: session isolation, logout cleanup, idle TTL expiration, and rate limiting', async () => {
  const lockMod = await import('./modules/library/folder-lock.js')

  async function apiWithCookie<T>(
    sessionCookie: string,
    path: string,
    init: RequestInit = {}
  ): Promise<{ status: number; body: T; setCookie: string | null }> {
    const headers = new Headers(init.headers)
    headers.set('Origin', origin)
    if (sessionCookie) headers.set('Cookie', sessionCookie)
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    const res = await app.fetch(new Request(`${origin}${path}`, { ...init, headers }))
    const sc = res.headers.get('set-cookie')
    const body = (await res.json().catch(() => ({}))) as T
    return { status: res.status, body, setCookie: sc ? sc.split(';')[0] : null }
  }

  // Open two independent sessions (Session A and Session B) for the SAME account
  const loginA = await apiWithCookie<{ user: { id: string } }>('', '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'locktester', password: 'strong-password-123' })
  })
  assert.equal(loginA.status, 200)
  const cookieA = loginA.setCookie!

  const loginB = await apiWithCookie<{ user: { id: string } }>('', '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'locktester', password: 'strong-password-123' })
  })
  assert.equal(loginB.status, 200)
  const cookieB = loginB.setCookie!
  assert.notEqual(cookieA, cookieB)

  // Create a locked folder + child note in Session A
  const folderRes = await apiWithCookie<{ page: { id: string } }>(cookieA, '/api/pages', {
    method: 'POST',
    body: JSON.stringify({ title: 'Pasta Sessão Isolada' })
  })
  assert.equal(folderRes.status, 201)
  const folderId = folderRes.body.page.id

  const childRes = await apiWithCookie<{ page: { id: string } }>(cookieA, '/api/pages', {
    method: 'POST',
    body: JSON.stringify({ title: 'Nota Sessão Isolada', parentId: folderId })
  })
  assert.equal(childRes.status, 201)
  const childId = childRes.body.page.id

  assert.equal(
    (
      await apiWithCookie(cookieA, `/api/pages/${folderId}/password`, {
        method: 'POST',
        body: JSON.stringify({ password: 'senha-ciclo-vida' })
      })
    ).status,
    200
  )

  // 1. Session isolation: Session A has it unlocked, Session B MUST be blocked (423)
  assert.equal((await apiWithCookie(cookieA, `/api/pages/${childId}`)).status, 200)
  assert.equal((await apiWithCookie(cookieB, `/api/pages/${childId}`)).status, 423)

  // 2. Logout clears Session A's unlocked state
  assert.equal((await apiWithCookie(cookieA, '/api/auth/logout', { method: 'POST' })).status, 200)
  const tokenA = decodeURIComponent(cookieA.split('=')[1] || '')
  lockMod.runWithFolderLockScope(lockMod.sessionScopeKey(tokenA), () => {
    assert.equal(lockMod.getUnlockedFolderIds(userId).has(folderId), false)
  })

  // 3. Rate limiting on Session B: 5 wrong attempts -> 403, 6th -> 429
  for (let i = 0; i < 5; i++) {
    const attempt = await apiWithCookie(cookieB, `/api/pages/${folderId}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ password: `errada-${i}` })
    })
    assert.equal(attempt.status, 403)
  }
  const rateLimited = await apiWithCookie(cookieB, `/api/pages/${folderId}/unlock`, {
    method: 'POST',
    body: JSON.stringify({ password: 'senha-ciclo-vida' })
  })
  assert.equal(rateLimited.status, 429)

  // 4. Idle TTL expiration on a fresh Session C
  const loginC = await apiWithCookie<{ user: { id: string } }>('', '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'locktester', password: 'strong-password-123' })
  })
  assert.equal(loginC.status, 200)
  const cookieC = loginC.setCookie!

  try {
    lockMod.setFolderUnlockIdleTtlMs(60)
    assert.equal(
      (
        await apiWithCookie(cookieC, `/api/pages/${folderId}/unlock`, {
          method: 'POST',
          body: JSON.stringify({ password: 'senha-ciclo-vida' })
        })
      ).status,
      200
    )
    assert.equal((await apiWithCookie(cookieC, `/api/pages/${childId}`)).status, 200)
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal((await apiWithCookie(cookieC, `/api/pages/${childId}`)).status, 423)
  } finally {
    lockMod.setFolderUnlockIdleTtlMs(lockMod.DEFAULT_FOLDER_UNLOCK_IDLE_TTL_MS)
  }
})
