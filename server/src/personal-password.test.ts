import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

test('local password: no registration, existing owner preserved, APIs locked, session and logout', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-password-test-'))
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'PERSONAL_PASSWORD'
  process.env.CATSTUDY_LOCAL_PASSWORD = 'fixture-local-password'
  process.env.CATSTUDY_LOCAL_OWNER_ID = ''
  process.env.HOST = '127.0.0.1'
  process.env.PORT = '18787'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  process.env.COOKIE_SECURE = 'false'
  const { db } = await import('./persistence/connection.js')
  db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(
    'owner',
    'Existing name',
    'unchanged-hash',
    'date'
  )
  db.prepare('INSERT INTO pages (id,user_id,parent_id,title,content_json,plain_text,tags_json,pinned,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(
    'note',
    'owner',
    null,
    'Preserved note',
    '{"type":"doc"}',
    'Preserved text',
    '[]',
    0,
    'date',
    'date'
  )
  const { createApp } = await import('./app.js')
  const app = createApp()
  const env = { incoming: { socket: { remoteAddress: '127.0.0.1' } } }
  let cookie = ''
  const request = async (path: string, method = 'GET', body?: unknown) =>
    app.request(
      'http://127.0.0.1:18787/api' + path,
      {
        method,
        headers: {
          host: '127.0.0.1:18787',
          origin: 'http://localhost:5173',
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {})
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      },
      env
    )
  try {
    assert.deepEqual(await request('/auth/status').then((r) => r.json()), {
      mode: 'PERSONAL_PASSWORD',
      setupNeeded: false,
      user: null
    })
    for (const path of [
      '/pages',
      '/pages/note',
      '/workspace/library',
      '/backup',
      '/me',
      '/ai/settings'
    ])
      assert.equal((await request(path)).status, 401)
    assert.equal(
      (await request('/auth/setup', 'POST', { username: 'new', password: 'any' })).status,
      401
    )
    assert.equal((await request('/auth/login', 'POST', { password: 'wrong' })).status, 401)
    const login = await request('/auth/login', 'POST', { password: 'fixture-local-password' })
    assert.equal(login.status, 200)
    assert.equal((await login.json()).user.id, 'owner')
    const header = login.headers.get('set-cookie')!
    assert.match(header, /HttpOnly/)
    assert.match(header, /SameSite=Strict/)
    cookie = header.split(';')[0]
    assert.equal((await request('/auth/status').then((r) => r.json())).user.id, 'owner')
    assert.equal(
      (await request('/pages/note').then((r) => r.json())).page.plainText,
      'Preserved text'
    )
    assert.equal((await request('/auth/setup', 'POST', {})).status, 409)
    assert.equal((db.prepare('SELECT COUNT(*) n FROM users').get() as { n: number }).n, 1)
    assert.equal(
      (db.prepare('SELECT password_hash FROM users').get() as { password_hash: string })
        .password_hash,
      'unchanged-hash'
    )
    // A session belonging to another stored owner cannot unlock this library.
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other', 'Other', 'hash', 'date')
    const { createSession } = await import('./modules/auth/repository.js')
    const { SESSION_COOKIE } = await import('./modules/auth/session.js')
    const savedCookie = cookie
    cookie = `${SESSION_COOKIE}=${createSession('other')}`
    assert.equal((await request('/pages')).status, 401)
    cookie = savedCookie
    assert.equal((await request('/auth/logout', 'POST')).status, 200)
    assert.equal((await request('/pages')).status, 401)
    assert.equal((await request('/auth/status').then((r) => r.json())).user, null)
    cookie = ''
    for (let attempt = 0; attempt < 6; attempt++)
      assert.equal((await request('/auth/login', 'POST', { password: 'wrong' })).status, 401)
    assert.equal(
      (await request('/auth/login', 'POST', { password: 'fixture-local-password' })).status,
      429
    )
  } finally {
    db.close()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'catstudy-password-test-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
