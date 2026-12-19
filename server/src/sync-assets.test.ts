import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

async function startNode(root: string, name: string) {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = (socket.address() as { port: number }).port
  await new Promise<void>((res) => socket.close(() => res()))
  const base = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: resolve(import.meta.dirname, '..'),
    windowsHide: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      UPLOAD_DIR: join(dir, 'uploads'),
      CATSTUDY_MODE: 'AUTHENTICATED',
      CATHUB_ENABLE_LEGACY_SYNC: '1',
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base,
      NODE_ENV: 'test'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let logs = ''
  let cookie = ''
  child.stdout?.on('data', (d) => (logs += String(d)))
  child.stderr?.on('data', (d) => (logs += String(d)))
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`Node ${name} exited early: ${logs}`)
    try {
      if ((await fetch(`${base}/api/health`)).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 80))
  }
  const req = async (path: string, method = 'GET', body?: unknown) => {
    const isForm = body instanceof FormData
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: {
        origin: base,
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined && !isForm ? { 'content-type': 'application/json' } : {})
      },
      ...(body !== undefined ? { body: isForm ? body : JSON.stringify(body) } : {})
    })
    const setCookie = res.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0]
    return res
  }
  const setup = await req('/auth/setup', 'POST', {
    username: `sync-${name}`,
    password: 'SyncAssetsPassword!2026'
  })
  assert.equal(setup.status, 201)
  return { child, base, req }
}

test('notes-only sync preserves PDF links but never transfers attachments, including legacy opt-in and E2E', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cathub-sync-assets-'))
  const children: Array<ReturnType<typeof spawn>> = []
  try {
    const server = await startNode(root, 'server')
    const client = await startNode(root, 'client')
    const clientE2e = await startNode(root, 'client-e2e')
    children.push(server.child, client.child, clientE2e.child)

    const syncPassword = 'sync-assets-secret-2026'
    assert.equal(
      (await server.req('/sync/config', 'PUT', { role: 'server', password: syncPassword })).status,
      200
    )

    // Upload a PDF attachment to /api/workspace/assets on the server
    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8')
    const form = new FormData()
    form.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'guia-estudo.pdf')
    const uploadRes = await server.req('/workspace/assets', 'POST', form)
    assert.equal(uploadRes.status, 201)
    const { id: assetId } = (await uploadRes.json()) as { id: string }

    // Create a note referencing the PDF asset
    const noteRes = await server.req('/pages', 'POST', {
      title: 'Nota com PDF da Galeria',
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Abrir PDF',
                marks: [{ type: 'link', attrs: { href: `/api/workspace/assets/${assetId}` } }]
              }
            ]
          }
        ]
      }
    })
    assert.equal(noteRes.status, 201)

    // Verify JSON backup still excludes gallery assets (uploads array empty, no base64 PDF)
    const backupRes = await server.req('/backup')
    assert.equal(backupRes.status, 200)
    const backup = await backupRes.json()
    assert.equal(backup.uploads.length, 0)
    assert.ok(!JSON.stringify(backup).includes(pdfBytes.toString('base64')))

    // 1. Default client config (syncAssets = false): note syncs, PDF asset does NOT sync
    const cfgOff = await client.req('/sync/config', 'PUT', {
      role: 'client',
      serverUrl: server.base,
      password: syncPassword,
      e2eEnabled: false
    })
    assert.equal(cfgOff.status, 200)
    assert.equal((await cfgOff.json()).syncAssets, false)
    assert.equal((await client.req('/sync/now', 'POST')).status, 200)
    assert.equal((await client.req(`/workspace/assets/${assetId}`)).status, 404)

    // 2. Legacy opt-in cannot enable attachment transfers.
    const cfgOn = await client.req('/sync/config', 'PUT', {
      role: 'client',
      serverUrl: server.base,
      password: syncPassword,
      e2eEnabled: false,
      syncAssets: true
    })
    assert.equal(cfgOn.status, 200)
    assert.equal((await cfgOn.json()).syncAssets, false)
    assert.equal((await client.req('/sync/now', 'POST')).status, 200)
    const pulledPdf = await client.req(`/workspace/assets/${assetId}`)
    assert.equal(pulledPdf.status, 404)

    // 3. E2E transfers the note and PDF link without the PDF bytes.
    const e2ePdfBytes = Buffer.from('%PDF-1.4\n% E2E encrypted attachment test\n%%EOF\n', 'utf8')
    const e2eForm = new FormData()
    e2eForm.append('file', new Blob([e2ePdfBytes], { type: 'application/pdf' }), 'segredo.pdf')
    const e2eAssetId = ((await (await client.req('/workspace/assets', 'POST', e2eForm)).json()) as { id: string }).id
    assert.equal(
      (
        await client.req('/pages', 'POST', {
          title: 'Nota E2E com PDF',
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'PDF E2E',
                    marks: [{ type: 'link', attrs: { href: `/api/workspace/assets/${e2eAssetId}` } }]
                  }
                ]
              }
            ]
          }
        })
      ).status,
      201
    )
    assert.equal(
      (
        await client.req('/sync/config', 'PUT', {
          role: 'client',
          serverUrl: server.base,
          password: syncPassword,
          e2eEnabled: true,
          syncAssets: true
        })
      ).status,
      200
    )
    assert.equal((await client.req('/sync/now', 'POST')).status, 200)

    // A second E2E client also receives only notes and links.
    assert.equal(
      (
        await clientE2e.req('/sync/config', 'PUT', {
          role: 'client',
          serverUrl: server.base,
          password: syncPassword,
          e2eEnabled: true,
          syncAssets: true
        })
      ).status,
      200
    )
    assert.equal((await clientE2e.req('/sync/now', 'POST')).status, 200)
    const e2eDownloaded = await clientE2e.req(`/workspace/assets/${e2eAssetId}`)
    assert.equal(e2eDownloaded.status, 404)
    const notes = await (await clientE2e.req('/pages')).json()
    assert.ok(notes.pages.some((page: { title: string }) => page.title === 'Nota E2E com PDF'))

    // Paused transports reject requests before touching saved configurations.
    for (const [path, method] of [
      ['/folder-sync/status', 'GET'], ['/folder-sync/now', 'POST'],
      ['/backup/cloud', 'GET'], ['/backup/cloud/supabase/push', 'POST'],
      ['/drive-vault/status', 'GET'], ['/drive-vault/push', 'POST'], ['/drive-vault/oauth/start', 'POST']
    ]) assert.equal((await client.req(path, method)).status, 409)

    const handshake = await (await fetch(`${server.base}/api/sync/handshake`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: syncPassword, deviceId: 'notes-only-test', mode: 'standard' })
    })).json()
    assert.equal(handshake.notesOnly, true)
    const encryptedHandshake = await (await fetch(`${server.base}/api/sync/handshake`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: syncPassword, deviceId: 'notes-only-e2e', mode: 'e2e' })
    })).json()
    const encryptedAttachment = await fetch(`${server.base}/api/sync/push`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${encryptedHandshake.token}` },
      body: JSON.stringify({ vaultItems: [{ entityType: 'asset', entityId: 'pdf-1234', ciphertextJson: 'binary' }] })
    })
    assert.equal(encryptedAttachment.status, 409)

    for (const payload of [{ uploads: [{ id: 'image-1234' }] }, { assets: [{ id: 'pdf-1234' }] }]) {
      const response = await fetch(`${server.base}/api/sync/push`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${handshake.token}` },
        body: JSON.stringify(payload)
      })
      assert.equal(response.status, 409)
    }

  } finally {
    for (const child of children) {
      if (child.exitCode === null) child.kill()
    }
    await new Promise((r) => setTimeout(r, 250))
    rmSync(root, { recursive: true, force: true })
  }
})
