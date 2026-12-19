import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tempDir = mkdtempSync(join(tmpdir(), 'cathub-cloud-backup-test-'))
process.env.DATA_DIR = tempDir
process.env.UPLOAD_DIR = join(tempDir, 'uploads')
process.env.CATSTUDY_MODE = 'PERSONAL_LOCAL'
process.env.CATSTUDY_LOCAL_OWNER_ID = 'cloud-test-user'
process.env.CATSTUDY_SECRET_STORE = 'file'
process.env.HOST = '127.0.0.1'

import { Hono } from 'hono'
import type { AppEnv } from './http/types.js'
const { db } = await import('./persistence/connection.js')
const { backupRoutes } = await import('./modules/backup/routes.js')
const {
  deleteCloudBackupConfig,
  deleteCloudBackupVersion,
  getCloudBackupStatus,
  listCloudBackupVersions,
  pushCloudBackup,
  restoreCloudBackup,
  saveCloudBackupConfig,
  testCloudBackupConnection
} = await import('./modules/backup/cloud-storage.js')

const userId = 'cloud-test-user'

before(() => {
  db.prepare(
    'INSERT OR IGNORE INTO users(id, username, password_hash, created_at) VALUES(?, ?, ?, ?)'
  ).run(userId, 'cloud-tester', 'hash', new Date().toISOString())
})

after(() => {
  try {
    db.close()
  } catch {
    // ignore
  }
  rmSync(tempDir, { recursive: true, force: true })
})

test('salva credenciais seladas sem expor segredos e valida URL/bucket/prefixo', () => {
  assert.throws(
    () =>
      saveCloudBackupConfig(userId, 'supabase', {
        projectUrl: 'http://insecure.supabase.co',
        bucket: 'cathub-backups',
        authMode: 'token',
        apiKey: 'secret-token'
      }),
    /HTTPS/
  )

  assert.throws(
    () =>
      saveCloudBackupConfig(userId, 'supabase', {
        projectUrl: 'https://127.0.0.1',
        bucket: 'cathub-backups',
        authMode: 'token',
        apiKey: 'secret-token'
      }),
    /localhost|SSRF/i
  )

  assert.throws(
    () =>
      saveCloudBackupConfig(userId, 'firebase', {
        bucket: 'bad/bucket',
        authMode: 'token',
        accessToken: 'tok'
      }),
    /bucket inválido/i
  )

  const saved = saveCloudBackupConfig(userId, 'supabase', {
    projectUrl: 'https://demo-project.supabase.co/',
    bucket: 'cathub-backups',
    prefix: '{uid}/backups',
    authMode: 'email',
    email: 'owner@example.com',
    apiKey: 'sb_publishable_123',
    password: 'super-secret-password'
  })

  assert.equal(saved.configured, true)
  assert.equal(saved.config.projectUrl, 'https://demo-project.supabase.co')
  assert.equal(saved.hasApiKey, true)
  assert.equal(saved.hasPassword, true)
  assert.equal(JSON.stringify(saved).includes('super-secret-password'), false)
  assert.equal(JSON.stringify(saved).includes('sb_publishable_123'), false)

  // Updating non-secret field preserves sealed secrets
  const updated = saveCloudBackupConfig(userId, 'supabase', {
    prefix: '{uid}/cathub-backups'
  })
  assert.equal(updated.config.prefix, '{uid}/cathub-backups')
  assert.equal(updated.hasApiKey, true)
  assert.equal(updated.hasPassword, true)

  const status = getCloudBackupStatus(userId)
  assert.equal(status.providers.supabase.configured, true)
  assert.equal(status.providers.firebase.configured, false)

  deleteCloudBackupConfig(userId, 'supabase')
  assert.equal(getCloudBackupStatus(userId).providers.supabase.configured, false)
})

test('fluxo completo Supabase Storage: auth, testar, enviar, listar, restaurar e excluir', async () => {
  const remoteObjects = new Map<string, { body: string; createdAt: string }>()

  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.toString())
    const method = (init?.method || 'GET').toUpperCase()
    const headers = new Headers(init?.headers)

    if (url.pathname === '/auth/v1/token' && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}')) as { email?: string; password?: string }
      if (body.email !== 'owner@example.com' || body.password !== 'pass-123') {
        return new Response(JSON.stringify({ error_description: 'Invalid login credentials' }), { status: 400 })
      }
      return new Response(
        JSON.stringify({ access_token: 'sb-jwt-token', user: { id: 'uid-supa-1' } }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }

    assert.equal(headers.get('authorization'), 'Bearer sb-jwt-token')
    assert.equal(headers.get('apikey'), 'sb_anon_key')

    if (url.pathname === '/storage/v1/object/list/cathub-backups' && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}')) as { prefix?: string }
      const prefix = body.prefix ? `${body.prefix}/` : ''
      const items = [...remoteObjects.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, entry]) => ({
          id: key,
          name: key.slice(prefix.length),
          created_at: entry.createdAt,
          metadata: { size: Buffer.byteLength(entry.body, 'utf8') }
        }))
      return new Response(JSON.stringify(items), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }

    if (url.pathname.startsWith('/storage/v1/object/cathub-backups/')) {
      const key = decodeURIComponent(url.pathname.replace('/storage/v1/object/cathub-backups/', ''))
      if (method === 'POST') {
        remoteObjects.set(key, { body: String(init?.body || ''), createdAt: new Date().toISOString() })
        return new Response(JSON.stringify({ Key: `cathub-backups/${key}` }), { status: 200 })
      }
      if (method === 'GET') {
        const entry = remoteObjects.get(key)
        if (!entry) return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 })
        return new Response(entry.body, { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (method === 'DELETE') {
        remoteObjects.delete(key)
        return new Response(JSON.stringify({ message: 'Successfully deleted' }), { status: 200 })
      }
    }

    return new Response('Unhandled mock route', { status: 500 })
  }

  saveCloudBackupConfig(userId, 'supabase', {
    projectUrl: 'https://demo.supabase.co',
    bucket: 'cathub-backups',
    prefix: '{uid}/cathub',
    authMode: 'email',
    email: 'owner@example.com',
    apiKey: 'sb_anon_key',
    password: 'pass-123'
  })

  try {
    // Seed a note for the user
    const nowIso = new Date().toISOString()
    db.prepare(
      `INSERT INTO pages(id, user_id, parent_id, title, content_json, plain_text, tags_json, pinned, created_at, updated_at)
       VALUES(?, ?, NULL, ?, ?, ?, '[]', 0, ?, ?)`
    ).run('note-cloud-1', userId, 'Nota Supabase', '{"type":"doc","content":[]}', 'conteúdo teste', nowIso, nowIso)

    const tested = await testCloudBackupConnection(userId, 'supabase', {}, { fetchFn: mockFetch })
    assert.equal(tested.ok, true)
    assert.equal(tested.resolvedPrefix, 'uid-supa-1/cathub')

    const pushed = await pushCloudBackup(userId, 'supabase', { fetchFn: mockFetch })
    assert.equal(pushed.ok, true)
    assert.equal(pushed.versions.length, 1)
    assert.match(pushed.uploaded.path, /^uid-supa-1\/cathub\/cathub-backup-.*\.json$/)

    // Delete the local note, then restore from Supabase Storage
    db.prepare('DELETE FROM pages WHERE user_id = ?').run(userId)
    assert.equal(
      (db.prepare('SELECT COUNT(*) n FROM pages WHERE user_id = ?').get(userId) as { n: number }).n,
      0
    )

    const restored = await restoreCloudBackup(
      userId,
      'supabase',
      { path: pushed.uploaded.path },
      { fetchFn: mockFetch }
    )
    assert.equal(restored.ok, true)
    const restoredNote = db
      .prepare('SELECT title FROM pages WHERE title = ? AND user_id = ?')
      .get('Nota Supabase', userId) as { title: string } | undefined
    assert.equal(restoredNote?.title, 'Nota Supabase')

    // Reject path traversal / out-of-prefix restore
    await assert.rejects(
      () =>
        restoreCloudBackup(
          userId,
          'supabase',
          { path: 'other-user/cathub/cathub-backup-2026.json' },
          { fetchFn: mockFetch }
        ),
      /fora da pasta/i
    )

    const deleted = await deleteCloudBackupVersion(userId, 'supabase', pushed.uploaded.path, {
      fetchFn: mockFetch
    })
    assert.equal(deleted.versions.length, 0)
  } finally {
    deleteCloudBackupConfig(userId, 'supabase')
  }
})

test('fluxo completo Firebase Cloud Storage: auth, testar, enviar, listar e restaurar', async () => {
  const remoteObjects = new Map<string, { body: string; createdAt: string }>()

  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.toString())
    const method = (init?.method || 'GET').toUpperCase()
    const headers = new Headers(init?.headers)

    if (url.hostname === 'identitytoolkit.googleapis.com' && method === 'POST') {
      assert.equal(url.searchParams.get('key'), 'fb-web-api-key')
      return new Response(
        JSON.stringify({ idToken: 'fb-id-token', localId: 'uid-fb-9' }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }

    assert.equal(url.hostname, 'firebasestorage.googleapis.com')
    assert.equal(headers.get('authorization'), 'Firebase fb-id-token')

    if (url.pathname === '/v0/b/my-proj.firebasestorage.app/o' && method === 'GET') {
      const prefix = url.searchParams.get('prefix') || ''
      const items = [...remoteObjects.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, entry]) => ({
          name: key,
          size: String(Buffer.byteLength(entry.body, 'utf8')),
          timeCreated: entry.createdAt
        }))
      return new Response(JSON.stringify({ items }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }

    if (url.pathname === '/v0/b/my-proj.firebasestorage.app/o' && method === 'POST') {
      const name = url.searchParams.get('name') || ''
      remoteObjects.set(name, { body: String(init?.body || ''), createdAt: new Date().toISOString() })
      return new Response(JSON.stringify({ name }), { status: 200 })
    }

    if (url.pathname.startsWith('/v0/b/my-proj.firebasestorage.app/o/')) {
      const key = decodeURIComponent(
        url.pathname.replace('/v0/b/my-proj.firebasestorage.app/o/', '')
      )
      if (method === 'GET') {
        const entry = remoteObjects.get(key)
        if (!entry) return new Response(JSON.stringify({ error: { message: 'Not Found' } }), { status: 404 })
        return new Response(entry.body, { status: 200 })
      }
      if (method === 'DELETE') {
        remoteObjects.delete(key)
        return new Response(null, { status: 204 })
      }
    }

    return new Response('Unhandled Firebase mock route', { status: 500 })
  }

  saveCloudBackupConfig(userId, 'firebase', {
    bucket: 'gs://my-proj.firebasestorage.app',
    prefix: 'cathub-backups/{uid}',
    authMode: 'email',
    email: 'owner@example.com',
    apiKey: 'fb-web-api-key',
    password: 'fb-password'
  })

  const tested = await testCloudBackupConnection(userId, 'firebase', {}, { fetchFn: mockFetch })
  assert.equal(tested.ok, true)
  assert.equal(tested.resolvedPrefix, 'cathub-backups/uid-fb-9')

  const pushed = await pushCloudBackup(userId, 'firebase', { fetchFn: mockFetch })
  assert.equal(pushed.ok, true)
  assert.match(pushed.uploaded.path, /^cathub-backups\/uid-fb-9\/cathub-backup-.*\.json$/)

  const listed = await listCloudBackupVersions(userId, 'firebase', { fetchFn: mockFetch })
  assert.equal(listed.versions.length, 1)

  const deleted = await deleteCloudBackupVersion(userId, 'firebase', pushed.uploaded.path, {
    fetchFn: mockFetch
  })
  assert.equal(deleted.versions.length, 0)
  deleteCloudBackupConfig(userId, 'firebase')
})

test('rotas HTTP /api/backup/cloud funcionam no app', async () => {
  const app = new Hono<AppEnv>()
  app.use('/api/*', async (c, next) => {
    c.set('userId', userId)
    c.set('username', 'cloud-tester')
    await next()
  })
  app.route('/api', backupRoutes())

  const res1 = await app.request('http://127.0.0.1:8787/api/backup/cloud')
  assert.equal(res1.status, 200)
  const body1 = (await res1.json()) as { providers: { supabase: { configured: boolean } } }
  assert.equal(body1.providers.supabase.configured, false)

  const res2 = await app.request('http://127.0.0.1:8787/api/backup/cloud/supabase', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      projectUrl: 'https://route-test.supabase.co',
      bucket: 'cathub-backups',
      authMode: 'token',
      apiKey: 'token-abc'
    })
  })
  assert.equal(res2.status, 200)
  const body2 = (await res2.json()) as { provider: { configured: boolean; hasApiKey: boolean } }
  assert.equal(body2.provider.configured, true)
  assert.equal(body2.provider.hasApiKey, true)

  const res3 = await app.request('http://127.0.0.1:8787/api/backup/cloud/supabase', {
    method: 'DELETE'
  })
  assert.equal(res3.status, 200)
})
