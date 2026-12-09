import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { FileWorkspace } from './modules/local-workspace/files.js'
import { LocalWorkspaceService } from './modules/local-workspace/service.js'

test('library uploads stream books beyond both former 20 MB and 65 MB limits', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cathub-large-assets-'))
  Object.assign(process.env, {
    DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'),
    CATSTUDY_MODE: 'AUTHENTICATED', CATSTUDY_LOCAL_OWNER_ID: '',
    PUBLIC_ORIGIN: 'http://localhost:5173'
  })
  const { createApp } = await import('./app.js')
  const { closeDb } = await import('./persistence/connection.js')
  const app = createApp()
  try {
    const setup = await app.request('/api/auth/setup', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'book-reader', password: 'book-reader-password' })
    })
    assert.equal(setup.status, 201)
    const cookie = setup.headers.get('set-cookie')!.split(';')[0]
    for (const declaredLength of [true, false]) {
      const expected = createHash('sha256')
      const totalChunks = 70
      const chunkSize = 1024 * 1024
      let sent = 0
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent === totalChunks) { controller.close(); return }
          const chunk = new Uint8Array(chunkSize).fill(sent++)
          expected.update(chunk)
          controller.enqueue(chunk)
        }
      })
      const response = await app.request('/api/workspace/assets', {
        method: 'POST', duplex: 'half', body,
        headers: {
          cookie, origin: 'http://localhost:5173',
          'content-type': 'application/octet-stream',
          'x-file-name': encodeURIComponent('Livro antigo – edição digital.pdf'),
          ...(declaredLength ? { 'content-length': String(totalChunks * chunkSize) } : {})
        }
      } as RequestInit)
      assert.equal(response.status, 201, await response.clone().text())
      const { id } = await response.json() as { id: string }
      const download = await app.request(`/api/workspace/assets/${id}?inline=1`, { headers: { cookie } })
      assert.equal(download.status, 200)
      assert.equal(download.headers.get('content-type'), 'application/pdf')
      assert.equal(download.headers.get('content-length'), String(totalChunks * chunkSize))
      const actual = createHash('sha256')
      const reader = download.body!.getReader()
      let received = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        received += value.length
        actual.update(value)
      }
      assert.equal(received, totalChunks * chunkSize)
      assert.equal(actual.digest('hex'), expected.digest('hex'))
      for (const [range, expectedBytes] of [
        ['bytes=0-15', new Uint8Array(16)],
        ['bytes=-16', new Uint8Array(16).fill(totalChunks - 1)]
      ] as const) {
        const partial = await app.request(`/api/workspace/assets/${id}?inline=1`, { headers: { cookie, range } })
        assert.equal(partial.status, 206)
        assert.equal(partial.headers.get('content-length'), '16')
        assert.deepEqual(new Uint8Array(await partial.arrayBuffer()), expectedBytes)
      }
      const outside = await app.request(`/api/workspace/assets/${id}`, { headers: { cookie, range: 'bytes=999999999-' } })
      assert.equal(outside.status, 416)
      assert.equal(outside.headers.get('content-range'), `bytes */${totalChunks * chunkSize}`)
    }
    const form = new FormData()
    form.append('file', new File(['legacy attachment'], 'old-client.txt'))
    const multipart = await app.request('/api/workspace/assets', {
      method: 'POST', headers: { cookie, origin: 'http://localhost:5173' }, body: form
    })
    assert.equal(multipart.status, 201)
    const legacyId = (await multipart.json() as { id: string }).id
    const legacyDownload = await app.request(`/api/workspace/assets/${legacyId}`, { headers: { cookie } })
    assert.equal(await legacyDownload.text(), 'legacy attachment')
    const staleRange = await app.request(`/api/workspace/assets/${legacyId}`, { headers: { cookie, range: 'bytes=0-3', 'if-range': '"old-etag"' } })
    assert.equal(staleRange.status, 200)
    assert.equal(await staleRange.text(), 'legacy attachment')
    const missingId = '00000000-0000-0000-0000-000000000000'
    const missing = await app.request(`/api/workspace/assets/${missingId}`, { headers: { cookie, 'if-none-match': `"asset-${missingId}-dl"` } })
    assert.equal(missing.status, 404)
    const blocked = await app.request('/api/workspace/assets', {
      method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'book.pdf' },
      body: 'private book'
    })
    assert.equal(blocked.status, 401)
    const stillLimited = await app.request('/api/auth/login', {
      method: 'POST', headers: { cookie, 'content-length': String(70 * 1024 * 1024) }, body: '{}'
    })
    assert.equal(stillLimited.status, 413)
  } finally {
    closeDb()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-large-assets-'))
    rmSync(directory, { recursive: true, force: true })
  }
})

test('interrupted book uploads leave no partial file or registered attachment', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cathub-interrupted-asset-'))
  try {
    const store = new FileWorkspace(directory, 'reader')
    const service = new LocalWorkspaceService(store)
    let sent = false
    const source = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) { controller.error(new Error('upload interrupted')); return }
        sent = true
        controller.enqueue(new Uint8Array(1024))
      }
    })
    await assert.rejects(service.saveAssetStream(source, 'book.pdf'), /upload interrupted/)
    assert.deepEqual(store.read('assets/index.json', {}), {})
    assert.deepEqual(readdirSync(join(store.root, 'assets')), [])
    for (let attempt = 0; attempt < 10; attempt++) {
      const immediatelyAborted = new ReadableStream<Uint8Array>({
        start(controller) { controller.error(new Error('aborted before open')) }
      })
      await assert.rejects(service.saveAssetStream(immediatelyAborted, 'book.pdf'), /aborted before open/)
      assert.deepEqual(readdirSync(join(store.root, 'assets')), [])
    }
  } finally {
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-interrupted-asset-'))
    rmSync(directory, { recursive: true, force: true })
  }
})

test('note synchronization has no 45 MB or 64 MB size limit', async () => {
  const { isUnlimitedLibraryWrite } = await import('./http/middleware.js')
  assert.equal(isUnlimitedLibraryWrite('POST', '/api/sync/push'), true)
  assert.equal(isUnlimitedLibraryWrite('POST', '/api/pages/offline-import'), true)

  const directory = mkdtempSync(join(tmpdir(), 'cathub-large-note-sync-'))
  const { DATA_DIR } = await import('./config.js')
  const { mkdirSync } = await import('node:fs')
  mkdirSync(DATA_DIR, { recursive: true })
  try {
    const {
      connectFolderPath,
      appendFolderOperation,
      writeFolderSnapshot,
      scanFolderState
    } = await import('./modules/sync/folder-files.js')
    const { recordHash } = await import('./modules/sync/folder-model.js')
    const { root: syncRoot, workspace } = connectFolderPath(directory)
    const workspaceId = workspace.id
    const deviceId = '22222222-2222-4222-8222-222222222222'
    const opId = '33333333-3333-4333-8333-333333333333'
    const snapId = '44444444-4444-4444-8444-444444444444'
    const nowIso = '2026-12-09T12:00:00.000Z'
    const bigText = 'a'.repeat(65 * 1024 * 1024)
    const record = {
      kind: 'page' as const,
      page: {
        id: 'large-note-1',
        parentId: null,
        title: 'Nota grande sem limite',
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: bigText }] }]
        },
        tags: [],
        pinned: false,
        createdAt: nowIso,
        updatedAt: nowIso
      },
      meta: null
    }
    const operation = {
      format: 'cathub-folder-operation' as const,
      version: 1 as const,
      workspaceId,
      id: opId,
      deviceId,
      noteId: 'large-note-1',
      parents: [],
      at: nowIso,
      record,
      hash: recordHash(record)
    }
    appendFolderOperation(syncRoot, operation)
    writeFolderSnapshot(syncRoot, {
      format: 'cathub-folder-snapshot',
      version: 1,
      workspaceId,
      id: snapId,
      deviceId,
      createdAt: nowIso,
      coveredIds: [opId],
      operations: [operation]
    })
    const state = await scanFolderState(syncRoot, workspaceId)
    assert.equal(state.operations.length, 1)
    assert.equal(state.snapshots.length, 1)
    assert.equal(state.operations[0].id, opId)
  } finally {
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-large-note-sync-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
