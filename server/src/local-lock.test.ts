import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Trilium-style optional local password lock toggles cleanly in PERSONAL_LOCAL', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-local-lock-'))
  process.env.DATA_DIR = dir
  process.env.CATSTUDY_LOCAL_OWNER_ID = ' '
  process.env.CATSTUDY_MODE = 'PERSONAL_LOCAL'
  process.env.HOST = '127.0.0.1'
  process.env.PORT = '18789'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  process.env.COOKIE_SECURE = 'false'

  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const app = createApp()
  const base = 'http://127.0.0.1:18789'
  const env = { incoming: { socket: { remoteAddress: '127.0.0.1' } } }
  let cookie = ''

  const req = (path: string, method = 'GET', body?: unknown) =>
    app.request(
      base + path,
      {
        method,
        headers: {
          host: '127.0.0.1:18789',
          origin: base,
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {})
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      },
      env
    )

  try {
    // 1. Default PERSONAL_LOCAL opens directly with no login
    const statusOpen = await (await req('/api/auth/status')).json()
    assert.equal(statusOpen.mode, 'PERSONAL_LOCAL')
    assert.ok(statusOpen.user?.id)
    assert.equal((await req('/api/pages')).status, 200)

    const lockBefore = await (await req('/api/auth/lock')).json()
    assert.equal(lockBefore.enabled, false)
    assert.equal(lockBefore.canConfigure, true)

    // 2. Enable Trilium-style single password lock
    const enableRes = await req('/api/auth/lock', 'PUT', {
      enabled: true,
      password: 'minha-senha-trilium'
    })
    assert.equal(enableRes.status, 200)
    const setCookieHeader = enableRes.headers.get('set-cookie') || ''
    assert.ok(setCookieHeader.length > 0)
    cookie = setCookieHeader.split(';')[0]

    // Current session stays unlocked
    assert.equal((await req('/api/pages')).status, 200)

    // Without cookie -> locked (401)
    const savedCookie = cookie
    cookie = ''
    assert.equal((await req('/api/pages')).status, 401)
    const statusLocked = await (await req('/api/auth/status')).json()
    assert.equal(statusLocked.mode, 'PERSONAL_PASSWORD')
    assert.equal(statusLocked.user, null)

    // Wrong password rejected; right password unlocks
    assert.equal(
      (await req('/api/auth/login', 'POST', { password: 'wrong' })).status,
      401
    )
    const loginRes = await req('/api/auth/login', 'POST', {
      password: 'minha-senha-trilium'
    })
    assert.equal(loginRes.status, 200)
    cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0]
    assert.equal((await req('/api/pages')).status, 200)

    // 3. Disable lock with current password -> back to passwordless PERSONAL_LOCAL
    assert.equal(
      (await req('/api/auth/lock', 'PUT', { enabled: false, currentPassword: 'wrong' })).status,
      401
    )
    const disableRes = await req('/api/auth/lock', 'PUT', {
      enabled: false,
      currentPassword: 'minha-senha-trilium'
    })
    assert.equal(disableRes.status, 200)
    cookie = ''
    assert.equal((await req('/api/pages')).status, 200)
    const statusReopened = await (await req('/api/auth/status')).json()
    assert.equal(statusReopened.mode, 'PERSONAL_LOCAL')
    assert.ok(statusReopened.user?.id)

    void savedCookie
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
