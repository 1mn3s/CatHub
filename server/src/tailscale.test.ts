import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import {
  isTailscaleIpv4,
  isTailscaleMagicDns,
  normalizeTailscaleTarget,
  tailscaleOriginsFromTarget
} from './http/tailscale.js'
import { allowedOrigin } from './http/origin.js'
import { localEndpoint } from './modules/ai/validation.js'

test('Tailscale IP/MagicDNS validation, multi-origin PUBLIC_ORIGIN, and AI CGNAT endpoints', () => {
  // Tailscale CGNAT range 100.64.0.0/10
  assert.equal(isTailscaleIpv4('100.64.0.1'), true)
  assert.equal(isTailscaleIpv4('100.100.100.100'), true)
  assert.equal(isTailscaleIpv4('100.127.255.254'), true)
  assert.equal(isTailscaleIpv4('100.63.255.255'), false)
  assert.equal(isTailscaleIpv4('100.128.0.1'), false)
  assert.equal(isTailscaleIpv4('192.168.1.10'), false)
  assert.equal(isTailscaleIpv4('8.8.8.8'), false)

  assert.equal(isTailscaleMagicDns('meu-pc.tail12ab3.ts.net'), true)
  assert.equal(isTailscaleMagicDns('evil-ts.net'), false)
  assert.equal(isTailscaleMagicDns('ts.net'), false)

  assert.equal(normalizeTailscaleTarget('100.80.12.34'), '100.80.12.34')
  assert.equal(normalizeTailscaleTarget('100.80.12.34:8787'), '100.80.12.34:8787')
  assert.equal(normalizeTailscaleTarget('http://100.80.12.34:8787/'), 'http://100.80.12.34:8787')
  assert.equal(
    normalizeTailscaleTarget('https://box.tail999.ts.net/'),
    'https://box.tail999.ts.net'
  )
  assert.equal(normalizeTailscaleTarget(''), '')

  for (const invalid of [
    '8.8.8.8',
    '192.168.1.10',
    '100.63.1.1',
    '100.128.0.1',
    'http://evil.example:8787',
    'http://user:pass@100.80.12.34:8787',
    'http://100.80.12.34:8787/path'
  ]) {
    assert.throws(() => normalizeTailscaleTarget(invalid))
  }

  // Multi-origin PUBLIC_ORIGIN + Tailscale extraOrigins in production
  const tsOrigins = tailscaleOriginsFromTarget('100.80.12.34', 8787)
  assert.ok(tsOrigins.includes('http://100.80.12.34:8787'))
  assert.equal(
    allowedOrigin(
      'http://100.80.12.34:8787',
      'http://localhost:8787,http://127.0.0.1:8787',
      'http://100.80.12.34:8787',
      false,
      8787,
      tsOrigins
    ),
    true
  )
  assert.equal(
    allowedOrigin(
      'http://127.0.0.1:8787',
      'http://localhost:8787,http://127.0.0.1:8787',
      'http://127.0.0.1:8787',
      false,
      8787,
      tsOrigins
    ),
    true
  )
  assert.equal(
    allowedOrigin(
      'http://evil.example:8787',
      'http://localhost:8787',
      'http://100.80.12.34:8787',
      false,
      8787,
      tsOrigins
    ),
    false
  )

  // AI localEndpoint allows Tailscale CGNAT 100.64.0.0/10 but rejects non-CGNAT 100.x
  assert.equal(localEndpoint('http://100.80.12.34:11434'), 'http://100.80.12.34:11434')
  assert.throws(() => localEndpoint('http://100.63.0.1:11434'))
  assert.throws(() => localEndpoint('http://100.128.0.1:11434'))
})

test('Tailscale integration: health CORS, dynamic /sync/network origin unlock, local-profile migration, and handshake rate limit', async () => {
  process.env.CATHUB_ENABLE_LEGACY_SYNC = '1'
  const dir = mkdtempSync(join(tmpdir(), 'catstudy-tailscale-test-'))
  process.env.DATA_DIR = dir
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.HOST = '0.0.0.0'
  process.env.PORT = '8787'
  process.env.PUBLIC_ORIGIN = 'http://localhost:8787'
  process.env.COOKIE_SECURE = 'false'
  process.env.NODE_ENV = 'production'

  const { db } = await import('./persistence/connection.js')
  const { createApp } = await import('./app.js')

  try {
    // Seed a single PERSONAL_LOCAL placeholder profile + note to verify smooth migration to AUTHENTICATED
    db.prepare('INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)').run(
      'legacy-local-id',
      'Perfil local',
      '!personal-local!',
      '2026-01-01T00:00:00.000Z'
    )
    db.prepare(
      'INSERT INTO pages(id,user_id,parent_id,title,content_json,plain_text,tags_json,pinned,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)'
    ).run(
      'preserved-note',
      'legacy-local-id',
      null,
      'Minha nota local',
      '{"type":"doc","content":[{"type":"paragraph"}]}',
      'Conteúdo preservado',
      '[]',
      0,
      '2026-01-01T00:00:00.000Z',
      '2026-01-01T00:00:00.000Z'
    )

    const app = createApp()

    // 1. /api/health supports CORS for Android WebView connect.html
    const health = await app.request('/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.headers.get('access-control-allow-origin'), '*')
    const preflight = await app.request('/api/health', { method: 'OPTIONS' })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*')

    // 2. Single '!personal-local!' profile triggers setupNeeded: true and upgrades in-place preserving data!
    const statusBefore = (await (await app.request('/api/auth/status')).json()) as {
      setupNeeded: boolean
    }
    assert.equal(statusBefore.setupNeeded, true)

    const setup = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:8787' },
      body: JSON.stringify({ username: 'lucas', password: 'StrongTailscalePassword!2026' })
    })
    assert.equal(setup.status, 201)
    const setupBody = (await setup.json()) as { user: { id: string; username: string } }
    assert.equal(setupBody.user.id, 'legacy-local-id')
    assert.equal(setupBody.user.username, 'lucas')
    const cookie = setup.headers.get('set-cookie')!.split(';')[0]

    const pagesRes = (await (await app.request('/api/pages', { headers: { cookie } })).json()) as {
      pages: Array<{ id: string }>
    }
    assert.ok(pagesRes.pages.some((p) => p.id === 'preserved-note'))

    // 3. Before configuring Tailscale IP, origin http://100.80.12.34:8787 is blocked (403)
    const blocked = await app.request('/api/pages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://100.80.12.34:8787',
        cookie
      },
      body: JSON.stringify({ title: 'Bloqueada' })
    })
    assert.equal(blocked.status, 403)

    // 4. Save Tailscale IP via PUT /api/sync/network -> immediately unlocks Tailscale origin!
    const saveNet = await app.request('/api/sync/network', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:8787',
        cookie
      },
      body: JSON.stringify({ tailscaleIp: '100.80.12.34' })
    })
    assert.equal(saveNet.status, 200)
    const netBody = (await saveNet.json()) as {
      network: { tailscaleIp: string; suggestedTailscaleUrl: string; remoteReady: boolean }
    }
    assert.equal(netBody.network.tailscaleIp, '100.80.12.34')
    assert.equal(netBody.network.suggestedTailscaleUrl, 'http://100.80.12.34:8787')
    assert.equal(netBody.network.remoteReady, true)

    const allowedOverTailscale = await app.request('/api/pages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://100.80.12.34:8787',
        cookie
      },
      body: JSON.stringify({ title: 'Criada via Tailscale' })
    })
    assert.equal(allowedOverTailscale.status, 201)

    // 5. Sync handshake rate limiting returns 429 after 10 failures for a device
    for (let i = 0; i < 10; i++) {
      const fail = await app.request('/api/sync/handshake', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: 'wrong-password', deviceId: 'attacker-device' })
      })
      assert.equal(fail.status, 401)
    }
    const throttled = await app.request('/api/sync/handshake', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'wrong-password', deviceId: 'attacker-device' })
    })
    assert.equal(throttled.status, 429)
  } finally {
    db.close()
    assert.ok(resolve(dir).startsWith(resolve(tmpdir()) + sep + 'catstudy-tailscale-test-'))
    rmSync(dir, { recursive: true, force: true })
  }
})
