import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { spawn } from 'node:child_process'
import { createServer as createNetServer } from 'node:net'
import { once } from 'node:events'
import {
  decryptWithPassphrase,
  encryptWithPassphrase,
  hashSyncPassword,
  verifySyncPassword
} from './modules/sync/crypto.js'

async function getFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = createNetServer()
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolvePort(port))
    })
    srv.on('error', reject)
  })
}

test('sync crypto hashes passwords with scrypt and encrypts/decrypts AES-256-GCM envelopes', () => {
  const hash = hashSyncPassword('minha-senha-segura')
  assert.equal(verifySyncPassword('minha-senha-segura', hash), true)
  assert.equal(verifySyncPassword('senha-errada', hash), false)

  const env = encryptWithPassphrase('Segredo das notas', 'chave-e2e-123')
  assert.equal(env.alg, 'aes-256-gcm')
  assert.equal(env.data.includes('Segredo'), false)
  assert.equal(decryptWithPassphrase(env, 'chave-e2e-123'), 'Segredo das notas')
  assert.throws(() => decryptWithPassphrase(env, 'chave-errada'))

  // E2E v2 with HKDF + AAD rejects cross-entity swapping/tampering
  const envV2 = encryptWithPassphrase('Nota autenticada', 'chave-e2e-123', undefined, 'page:note-1')
  assert.equal(envV2.v, 2)
  assert.equal(decryptWithPassphrase(envV2, 'chave-e2e-123', 'page:note-1'), 'Nota autenticada')
  assert.throws(() => decryptWithPassphrase(envV2, 'chave-e2e-123', 'page:note-2'))
  assert.throws(() => decryptWithPassphrase(envV2, 'chave-errada', 'page:note-1'))
})

test('Trilium-style notes sync over real HTTP between two isolated SQLite instances (notes only, image links, tombstones, conflicts, E2E)', async () => {
  const serverDir = mkdtempSync(join(tmpdir(), 'catstudy-sync-srv-'))
  const clientDir = mkdtempSync(join(tmpdir(), 'catstudy-sync-cli-'))
  const serverPort = await getFreePort()
  const serverBase = `http://127.0.0.1:${serverPort}`

  // Spawn real isolated Sync Server process
  const serverProc = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      DATA_DIR: serverDir,
      CATSTUDY_MODE: 'AUTHENTICATED',
      CATHUB_ENABLE_LEGACY_SYNC: '1',
      HOST: '127.0.0.1',
      PORT: String(serverPort),
      PUBLIC_ORIGIN: serverBase,
      NODE_ENV: 'test'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })

  let serverLogs = ''
  serverProc.stdout?.on('data', (d) => (serverLogs += String(d)))
  serverProc.stderr?.on('data', (d) => (serverLogs += String(d)))

  let closeClientDb: (() => void) | null = null

  try {
    // Wait until Sync Server /api/health responds
    let ready = false
    for (let i = 0; i < 80; i++) {
      if (serverProc.exitCode !== null) {
        throw new Error(`Sync server exited early (${serverProc.exitCode}): ${serverLogs}`)
      }
      try {
        const h = await fetch(`${serverBase}/api/health`)
        if (h.ok) {
          ready = true
          break
        }
      } catch {
        /* wait */
      }
      await new Promise((r) => setTimeout(r, 120))
    }
    assert.equal(ready, true, `Sync server did not start: ${serverLogs}`)

    // Setup account on Sync Server
    const srvSetup = await fetch(`${serverBase}/api/auth/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: serverBase },
      body: JSON.stringify({ username: 'syncserver', password: 'ServerPass123!' })
    })
    assert.equal(srvSetup.status, 201)
    const srvCookie = srvSetup.headers.get('set-cookie')!.split(';')[0]

    // Enable Sync Server role with password
    const srvCfgRes = await fetch(`${serverBase}/api/sync/config`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: serverBase, cookie: srvCookie },
      body: JSON.stringify({ role: 'server', password: 'SyncPassword!2026' })
    })
    assert.equal(srvCfgRes.status, 200)

    // Wrong password must fail with 401
    const badHandshake = await fetch(`${serverBase}/api/sync/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'wrong', deviceId: 'dev1', mode: 'standard' })
    })
    assert.equal(badHandshake.status, 401)

    // Invalid Bearer token must fail with 401
    const badPull = await fetch(`${serverBase}/api/sync/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer invalid-token' },
      body: JSON.stringify({})
    })
    assert.equal(badPull.status, 401)

    // Create a note directly on the Sync Server (simulating phone browser edit!)
    const srvNoteRes = await fetch(`${serverBase}/api/pages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: serverBase, cookie: srvCookie },
      body: JSON.stringify({
        title: 'Nota do Celular',
        tags: ['mobile'],
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Anotado no navegador do celular.' }] }]
        }
      })
    })
    assert.equal(srvNoteRes.status, 201)
    const serverNoteId = ((await srvNoteRes.json()) as { page: { id: string } }).page.id

    // Now boot local Client CatHub instance with its own isolated SQLite database!
    process.env.DATA_DIR = clientDir
    process.env.CATSTUDY_MODE = 'AUTHENTICATED'
    process.env.CATHUB_ENABLE_LEGACY_SYNC = '1'
    process.env.HOST = '127.0.0.1'
    process.env.PUBLIC_ORIGIN = 'http://127.0.0.1:5173'

    const { createApp } = await import('./app.js')
    const { db } = await import('./persistence/connection.js')
    closeClientDb = () => {
      try {
        db.close()
      } catch {
        /* ignore */
      }
    }
    const { runClientSync, updateSyncConfig, testRemoteConnection } = await import(
      './modules/sync/service.js'
    )
    const { listPages, listPageRevisionMeta, updatePageRow, getPage } = await import(
      './modules/library/repository.js'
    )

    const clientApp = createApp()
    const cliSetup = await clientApp.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:5173' },
      body: JSON.stringify({ username: 'notebook', password: 'ClientPass123!' })
    })
    assert.equal(cliSetup.status, 201)
    const cliCookie = cliSetup.headers.get('set-cookie')!.split(';')[0]
    const clientUserId = ((await cliSetup.json()) as { user: { id: string } }).user.id

    // Upload a real 1x1 PNG on client and attach it to a client note
    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    )
    const form = new FormData()
    form.append('file', new Blob([pngBytes], { type: 'image/png' }), 'diagrama.png')
    const upRes = await clientApp.request('/api/uploads', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:5173', cookie: cliCookie },
      body: form
    })
    assert.equal(upRes.status, 201)
    const { url: uploadUrl } = (await upRes.json()) as { url: string }

    const cliNoteRes = await clientApp.request('/api/pages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:5173', cookie: cliCookie },
      body: JSON.stringify({
        title: 'Nota do Notebook',
        tags: ['fisica', 'sync'],
        content: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Conteúdo criado no notebook.' }] },
            { type: 'image', attrs: { src: uploadUrl, alt: 'Diagrama' } }
          ]
        }
      })
    })
    assert.equal(cliNoteRes.status, 201)
    const clientNoteId = ((await cliNoteRes.json()) as { page: { id: string } }).page.id

    // Configure client -> Sync Server over real HTTP
    updateSyncConfig(clientUserId, {
      role: 'client',
      serverUrl: serverBase,
      password: 'SyncPassword!2026',
      e2eEnabled: false
    })

    const connTest = await testRemoteConnection(clientUserId)
    assert.equal(connTest.ok, true)

    // 1. Bidirectional Sync #1
    const sync1 = await runClientSync(clientUserId)
    assert.equal(sync1.ok, true)
    assert.ok(sync1.pushed >= 1)
    assert.ok(sync1.pulled >= 1)

    // Client received phone's note
    assert.ok(listPages(clientUserId).some((p) => p.id === serverNoteId && p.title === 'Nota do Celular'))

    // The note and its image reference arrive, but image bytes stay local.
    const srvPagesRes = await fetch(`${serverBase}/api/pages`, { headers: { cookie: srvCookie } })
    const srvPages = ((await srvPagesRes.json()) as { pages: Array<{ id: string; title: string }> }).pages
    assert.ok(srvPages.some((p) => p.id === clientNoteId && p.title === 'Nota do Notebook'))
    const srvImgRes = await fetch(`${serverBase}${uploadUrl}`, { headers: { cookie: srvCookie } })
    assert.equal(srvImgRes.status, 404)

    // 2. Simultaneous conflict preservation into note_snapshots
    // Edit on client first, then edit on server slightly later
    const cliRow = getPage(clientNoteId, clientUserId)!
    updatePageRow({
      ...cliRow,
      content_json: JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Versão editada no notebook offline' }] }]
      }),
      plain_text: 'Versão editada no notebook offline',
      updated_at: new Date(Date.now() + 2000).toISOString()
    })
    await new Promise((r) => setTimeout(r, 30))
    const srvPatch = await fetch(`${serverBase}/api/pages/${clientNoteId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: serverBase, cookie: srvCookie },
      body: JSON.stringify({
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Versão editada no celular' }] }]
        }
      })
    })
    assert.equal(srvPatch.status, 200)

    const sync2 = await runClientSync(clientUserId)
    assert.equal(sync2.ok, true)
    assert.ok(sync2.conflicts >= 1)
    const revisions = listPageRevisionMeta(clientNoteId, clientUserId)
    assert.ok(
      revisions.some((r) => r.reason === 'sync-conflict' && (r.preview.includes('notebook offline') || r.preview.includes('celular')))
    )

    // 3. Deletion propagation via tombstone -> archived to Trash on server!
    const cliDel = await clientApp.request(`/api/pages/${serverNoteId}`, {
      method: 'DELETE',
      headers: { origin: 'http://127.0.0.1:5173', cookie: cliCookie }
    })
    assert.equal(cliDel.status, 200)
    db.prepare('UPDATE sync_tombstones SET deleted_at=? WHERE user_id=? AND entity_id=?').run(
      new Date(Date.now() + 10_000).toISOString(),
      clientUserId,
      serverNoteId
    )
    const sync3 = await runClientSync(clientUserId)
    assert.equal(sync3.ok, true)
    const srvAfterDel = ((await (await fetch(`${serverBase}/api/pages`, { headers: { cookie: srvCookie } })).json()) as {
      pages: Array<{ id: string }>
    }).pages
    assert.equal(srvAfterDel.some((p) => p.id === serverNoteId), false)
    const srvTrash = ((await (await fetch(`${serverBase}/api/trash`, { headers: { cookie: srvCookie } })).json()) as {
      items: Array<{ id: string }>
    }).items
    assert.ok(srvTrash.some((t) => t.id === serverNoteId))

    // 4. Optional E2E AES-256-GCM vault mode roundtrip
    const secretCreate = await clientApp.request('/api/pages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:5173', cookie: cliCookie },
      body: JSON.stringify({
        title: 'Segredo Ultrassecreto E2E',
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'PalavraSecretaAES256' }] }]
        }
      })
    })
    const secretNoteId = ((await secretCreate.json()) as { page: { id: string } }).page.id

    updateSyncConfig(clientUserId, {
      role: 'client',
      serverUrl: serverBase,
      password: 'SyncPassword!2026',
      e2eEnabled: true,
      resetCursor: true
    })
    const e2ePush = await runClientSync(clientUserId)
    assert.equal(e2ePush.ok, true)

    // Verify the E2E secret note is NOT readable in server's plain /api/pages!
    const srvPlainPages = ((await (await fetch(`${serverBase}/api/pages`, { headers: { cookie: srvCookie } })).json()) as {
      pages: Array<{ id: string; title: string }>
    }).pages
    assert.equal(srvPlainPages.some((p) => p.id === secretNoteId), false)

    // Delete locally and re-pull from E2E vault with the same password -> must decrypt back!
    db.prepare('DELETE FROM pages WHERE id=? AND user_id=?').run(secretNoteId, clientUserId)
    db.prepare('DELETE FROM sync_tombstones WHERE entity_id=? AND user_id=?').run(secretNoteId, clientUserId)
    updateSyncConfig(clientUserId, {
      role: 'client',
      serverUrl: serverBase,
      password: 'SyncPassword!2026',
      e2eEnabled: true,
      resetCursor: true
    })
    const e2ePull = await runClientSync(clientUserId)
    assert.equal(e2ePull.ok, true)
    const restored = getPage(secretNoteId, clientUserId)
    assert.ok(restored)
    assert.equal(restored.title, 'Segredo Ultrassecreto E2E')
    assert.match(restored.plain_text, /PalavraSecretaAES256/)

    // Previously stored encrypted attachments never enter the outgoing payload.
    const { upsertVaultItems } = await import('./modules/sync/repository.js')
    const { handleServerPull } = await import('./modules/sync/service.js')
    upsertVaultItems(clientUserId, ['upload', 'asset'].map(entity_type => ({
      entity_type, entity_id: `legacy-${entity_type}`, ciphertext_json: 'legacy-binary',
      updated_at: new Date().toISOString(), deleted_at: null
    })))
    const legacyPull = await handleServerPull(clientUserId, 'e2e', {}, 1)
    assert.ok('vaultItems' in legacyPull)
    assert.equal(legacyPull.vaultItems?.some(item => item.entityType === 'upload' || item.entityType === 'asset'), false)
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM sync_vault_items WHERE user_id=? AND entity_type IN ('upload','asset')").get(clientUserId) as { n: number }).n, 2)

  } finally {
    closeClientDb?.()
    if (serverProc.exitCode === null) {
      const exited = once(serverProc, 'exit')
      serverProc.kill()
      await exited.catch(() => {})
    }
    assert.ok(resolve(serverDir).startsWith(resolve(tmpdir()) + sep + 'catstudy-sync-srv-'))
    assert.ok(resolve(clientDir).startsWith(resolve(tmpdir()) + sep + 'catstudy-sync-cli-'))
    rmSync(serverDir, { recursive: true, force: true })
    rmSync(clientDir, { recursive: true, force: true })
  }
})
