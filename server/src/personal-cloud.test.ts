import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as netServer } from 'node:net'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { encryptCloudItem, decryptCloudItem } from './modules/sync/cloud-crypto.js'
import { validateCloudProject, validatePublishableKey } from './modules/sync/supabase-transport.js'
import { chooseCloudRecord, cloudRecordHash, type CloudRecord } from './modules/sync/cloud-merge.js'

test('cloud encryption binds ciphertext to its owner and note; privileged keys and unsafe URLs are refused', () => {
  const key = randomBytes(32), value = { text: 'private text' }
  const encrypted = encryptCloudItem(value, key, 'owner', 'note')
  assert.deepEqual(decryptCloudItem(encrypted, key, 'owner', 'note'), value)
  assert.throws(() => decryptCloudItem(encrypted, key, 'other', 'note'))
  assert.throws(() => decryptCloudItem(encrypted, key, 'owner', 'other'))
  assert.throws(() => decryptCloudItem({ ...encrypted, data: 'AAAA' }, key, 'owner', 'note'))
  assert.throws(() => decryptCloudItem(encrypted, randomBytes(32), 'owner', 'note'))
  for (const url of ['http://fixture.supabase.co', 'https://fixture.supabase.co.evil.test', 'https://fixture.supabase.co/path', 'https://user:secret@fixture.supabase.co', 'http://127.0.0.1:54321']) assert.throws(() => validateCloudProject(url))
  assert.equal(validateCloudProject('https://fixture.supabase.co/'), 'https://fixture.supabase.co')
  assert.throws(() => validatePublishableKey('sb_secret_never-accepted'))
  assert.throws(() => validatePublishableKey(`eyJ.${Buffer.from('{"role":"service_role"}').toString('base64url')}.sig`))
})

test('three-way merge detects real edits, keeps writing over competing deletion and handles skewed clocks', () => {
  const page = (title: string, date: string): CloudRecord => ({ kind: 'page', page: { id: 'note-123', parentId: null, title, content: { type: 'doc', content: [{ type: 'paragraph' }] }, tags: [], pinned: false, createdAt: date, updatedAt: date }, meta: null })
  const original = page('Original', '2026-01-01'), oldRemote = page('Remote edited', '2020-01-01')
  assert.equal(chooseCloudRecord(original, oldRemote, cloudRecordHash(original)).source, 'remote')
  assert.equal(cloudRecordHash(original), cloudRecordHash(page('Original', '2030-01-01')))
  assert.equal(chooseCloudRecord(page('Local edit', '2026-01-01'), { kind: 'deleted', id: 'note-123', deletedAt: '2030-01-01' }, cloudRecordHash(original)).source, 'local')
  assert.equal(chooseCloudRecord(page('Local edit', '2026-01-01'), oldRemote, cloudRecordHash(original)).conflict, true)
})

test('PostgreSQL policies, RPCs and two offline devices keep personal cloud private and preserve notes', { timeout: 180000 }, async t => {
  const pg = new PGlite()
  const root = mkdtempSync(join(tmpdir(), 'cathub-personal-cloud-'))
  const children: ReturnType<typeof spawn>[] = []
  const owner = '11111111-1111-4111-8111-111111111111', outsider = '22222222-2222-4222-8222-222222222222'
  const publicKey = 'sb_publishable_fixture-test-key'
  const master = '  Minha senha mestra privada 2026  '
  const bodies: string[] = []
  const refreshTokens = new Map<string, string>(), accessTokens = new Map<string, string>()
  let offline = false, corrupt = false, changeRevision = false
  let duringPush: (() => Promise<void>) | null = null
  const rpc = async (actor: string, name: string, body: Record<string, unknown> = {}) => pg.transaction(async tx => {
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [actor])
    const args: Record<string, unknown[]> = { cathub_cloud_open: [], cathub_cloud_initialize: [JSON.stringify(body.p_keyring)], cathub_cloud_pull: [body.p_revision, body.p_after], cathub_cloud_push: [body.p_revision, JSON.stringify(body.p_items)] }
    const params = args[name]
    if (!params) throw Error('Unknown RPC')
    const casts: Record<string, string[]> = { cathub_cloud_open: [], cathub_cloud_initialize: ['jsonb'], cathub_cloud_pull: ['bigint', 'text'], cathub_cloud_push: ['bigint', 'jsonb'] }
    const result = await tx.query<{ result: any }>(`select public.${name}(${params.map((_, i) => `$${i + 1}::${casts[name][i]}`).join(',')}) as result`, params)
    return result.rows[0].result
  })
  const fixture = createServer(async (req, res) => {
    try {
      if (offline) { res.writeHead(503); res.end('{}'); return }
      let raw = ''
      for await (const chunk of req) raw += chunk.toString()
      bodies.push(raw)
      assert.equal(req.headers.apikey, publicKey)
      const body = JSON.parse(raw || '{}')
      let result
      if (req.url?.startsWith('/auth/v1/token')) {
        let actor: string
        if (req.url.includes('refresh_token')) {
          actor = refreshTokens.get(body.refresh_token) || ''
          refreshTokens.delete(body.refresh_token)
        } else {
          assert.equal(body.password, 'Conta-nuvem-diferente-2026')
          actor = body.email === 'me@example.test' ? owner : outsider
        }
        if (!actor) { res.writeHead(401); res.end('{}'); return }
        const refresh = randomUUID(), access = randomUUID()
        refreshTokens.set(refresh, actor); accessTokens.set(access, actor)
        result = { refresh_token: refresh, access_token: access, user: { id: actor, email: actor === owner ? 'me@example.test' : 'other@example.test' } }
      } else {
        const actor = accessTokens.get(String(req.headers.authorization || '').replace('Bearer ', ''))
        if (!actor) { res.writeHead(401); res.end('{}'); return }
        const name = req.url!.split('/').at(-1)!
        if (changeRevision && name === 'cathub_cloud_push') {
          changeRevision = false
          await pg.query('update public.cathub_cloud_vaults set revision=revision+1 where owner_id=$1', [owner])
        }
        if (name === 'cathub_cloud_push' && duringPush) { const action = duringPush; duringPush = null; await action() }
        result = await rpc(actor, name, body)
        if (corrupt && name === 'cathub_cloud_pull' && result.items.length) result.items[0].ciphertext.data = 'AAAA'
      }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(result))
    } catch (error) {
      const code = (error as { code?: string }).code
      res.writeHead(code === '42501' ? 403 : code === '40001' ? 409 : 400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ code: code || 'fixture-error' }))
    }
  })
  try {
    await pg.exec(`create role anon; create role authenticated; create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
      grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
      insert into auth.users values ('${owner}'), ('${outsider}');`)
    const migration = readFileSync(resolve(import.meta.dirname, '../../supabase/migrations/202612060001_personal_cloud.sql'), 'utf8')
    await pg.exec(migration)
    await pg.exec(migration) // idempotent deployment must not replace an existing keyring or notes
    await t.test('default deny, owner allowlist, direct writes denied, snapshot CAS and encrypted history', async () => {
      await assert.rejects(rpc(owner, 'cathub_cloud_open'), (e: any) => e.code === '42501')
      await pg.query('insert into cathub_private.cloud_owners values($1)', [owner])
      await assert.rejects(rpc(outsider, 'cathub_cloud_open'), (e: any) => e.code === '42501')
      await assert.rejects(pg.transaction(async tx => { await tx.exec('set local role anon'); return tx.query('select public.cathub_cloud_open()') }), (e: any) => e.code === '42501')
      await assert.rejects(pg.transaction(async tx => { await tx.exec('set local role authenticated'); return tx.query('delete from public.cathub_cloud_items') }), (e: any) => e.code === '42501')
      // Simulate an accidental read grant; RLS still isolates rows by Auth user.
      await pg.exec('grant select on public.cathub_cloud_vaults to authenticated')
      await rpc(owner, 'cathub_cloud_open')
      const rows = await pg.transaction(async tx => {
        await tx.exec('set local role authenticated')
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [outsider])
        return tx.query('select * from public.cathub_cloud_vaults')
      })
      assert.equal(rows.rows.length, 0)
      await pg.exec('revoke select on public.cathub_cloud_vaults from authenticated')
      await assert.rejects(rpc(owner, 'cathub_cloud_push', { p_revision: -1, p_items: [] }), (e: any) => e.code === '40001')
    })
    fixture.listen(0, '127.0.0.1'); await once(fixture, 'listening')
    const fixtureBase = `http://127.0.0.1:${(fixture.address() as { port: number }).port}`
    const start = async (name: string, password = master) => {
      const directory = join(root, name); mkdirSync(directory)
      const socket = netServer().listen(0, '127.0.0.1'); await once(socket, 'listening')
      const port = (socket.address() as { port: number }).port
      await new Promise<void>(r => socket.close(() => r()))
      const base = `http://127.0.0.1:${port}`
      const entry = pathToFileURL(resolve(import.meta.dirname, 'index.ts')).href
      const code = `const nativeFetch=globalThis.fetch;globalThis.fetch=(url,init)=>nativeFetch(String(url).replace('https://fixture.supabase.co',${JSON.stringify(fixtureBase)}),init);await import(${JSON.stringify(entry)});`
      const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
        cwd: resolve(import.meta.dirname, '..'), windowsHide: true,
        env: { ...process.env, DATA_DIR: directory, UPLOAD_DIR: join(directory, 'uploads'), CATSTUDY_MODE: 'PERSONAL_LOCAL', HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base, CATSTUDY_LOCAL_OWNER_ID: ' ' }, stdio: ['ignore', 'pipe', 'pipe']
      })
      children.push(child)
      let logs = ''
      child.stdout?.on('data', d => { logs += d }); child.stderr?.on('data', d => { logs += d })
      for (let i = 0; i < 150; i++) {
        if (child.exitCode !== null) throw Error(logs)
        try { if ((await fetch(base + '/api/health')).ok) break } catch {}
        await new Promise(r => setTimeout(r, 80))
      }
      const request = async (path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
        const res = await fetch(base + '/api' + path, { method, headers: { origin: base, 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
        return { code: res.status, data: await res.json() as any }
      }
      const enable = await request('/local-vault/enable', { password })
      assert.equal(enable.code, 200, JSON.stringify(enable.data))
      const connect = (overrides = {}) => request('/personal-cloud/connect', { projectUrl: 'https://fixture.supabase.co', publishableKey: publicKey, email: 'me@example.test', accountPassword: 'Conta-nuvem-diferente-2026', masterPassword: password, ...overrides })
      return { request, connect, directory, base }
    }
    const a = await start('device-a'), b = await start('device-b'), wrong = await start('wrong-password', 'Outra senha mestra privada 2026')
    const connectedA = await a.connect(), connectedB = await b.connect()
    assert.equal(connectedA.code, 200, JSON.stringify(connectedA.data))
    assert.equal(connectedB.code, 200, JSON.stringify(connectedB.data))
    assert.equal(connectedA.data.busy, false)
    assert.equal((await wrong.connect()).code, 409)
    assert.equal((await wrong.connect({ email: 'other@example.test' })).code, 403)
    assert.equal((await a.connect({ accountPassword: master })).code, 400)
    const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
    const secretText = 'NOTA-PESSOAL-NAO-PODE-APARECER-EM-TEXTO-CLARO'
    const parent = (await a.request('/pages', { title: 'Pasta privada', content: doc('Pasta') })).data.page
    const note = (await a.request('/pages', { title: 'Nota secreta', parentId: parent.id, content: doc(secretText) })).data.page
    const syncA = await a.request('/personal-cloud/now', {})
    assert.equal(syncA.code, 200, JSON.stringify(syncA.data))
    assert.equal(syncA.data.status.pendingChanges, 0)
    const syncB = await b.request('/personal-cloud/now', {})
    assert.equal(syncB.code, 200, JSON.stringify(syncB.data))
    assert.equal((await b.request('/pages/' + note.id)).data.page.parentId, parent.id)
    assert.ok(JSON.stringify((await b.request('/pages/' + note.id)).data).includes(secretText))
    assert.equal(bodies.join('').includes(master), false)
    assert.equal(bodies.join('').includes(secretText), false)
    assert.equal(bodies.join('').includes('Nota secreta'), false)
    const dump = await pg.query('select * from public.cathub_cloud_items')
    assert.equal(JSON.stringify(dump.rows).includes(secretText), false)
    await t.test('offline editing, conflicts, deletions, CAS retries, corrupt ciphertext and in-flight edits', async () => {
      offline = true
      assert.equal((await a.request('/pages/' + note.id, { content: doc('Edição local A') }, 'PATCH')).code, 200)
      assert.equal((await a.request('/personal-cloud/now', {})).code, 400)
      assert.ok(JSON.stringify((await a.request('/pages/' + note.id)).data).includes('Edição local A'))
      offline = false
      assert.equal((await b.request('/pages/' + note.id, { content: doc('Edição local B') }, 'PATCH')).code, 200)
      assert.equal((await a.request('/personal-cloud/now', {})).code, 200)
      const conflict = await b.request('/personal-cloud/now', {})
      assert.equal(conflict.code, 200, JSON.stringify(conflict.data))
      assert.equal(conflict.data.conflicts, 1)
      await a.request('/personal-cloud/now', {})
      assert.deepEqual((await a.request('/pages/' + note.id)).data.page.content, (await b.request('/pages/' + note.id)).data.page.content)
      assert.ok((await pg.query('select * from cathub_private.cloud_history')).rows.length > 0)
      corrupt = true
      const beforeCorruption = (await b.request('/pages/' + note.id)).data.page.content
      assert.equal((await b.request('/personal-cloud/now', {})).code, 409)
      assert.deepEqual((await b.request('/pages/' + note.id)).data.page.content, beforeCorruption)
      corrupt = false; changeRevision = true
      assert.equal((await b.request('/personal-cloud/now', {})).code, 409)
      assert.equal((await b.request('/personal-cloud/now', {})).code, 200)
      await a.request('/pages/' + note.id, { content: doc('Nova versão remota') }, 'PATCH')
      await a.request('/personal-cloud/now', {})
      duringPush = async () => { await b.request('/pages/' + note.id, { content: doc('Edição durante transferência') }, 'PATCH') }
      assert.equal((await b.request('/personal-cloud/now', {})).code, 409)
      assert.ok(JSON.stringify((await b.request('/pages/' + note.id)).data).includes('Edição durante transferência'))
      assert.equal((await b.request('/personal-cloud/now', {})).code, 200)
      await a.request('/personal-cloud/now', {})
      await a.request('/pages/' + note.id, undefined, 'DELETE')
      assert.equal((await a.request('/personal-cloud/now', {})).code, 200)
      assert.equal((await b.request('/personal-cloud/now', {})).code, 200)
      assert.equal((await b.request('/pages/' + note.id)).code, 404)
      const lock = await a.request('/local-vault/password', { secret: master, password: 'Nova senha mestra diferente 2026' })
      assert.equal(lock.code, 409)
      const disconnected = await a.request('/personal-cloud/disconnect', {})
      assert.equal(disconnected.code, 200)
      assert.equal(disconnected.data.connected, false)
      assert.equal((await a.request('/pages/' + parent.id)).code, 200)
      assert.equal((await a.connect()).code, 200)
      assert.equal((await a.request('/personal-cloud/now', {})).code, 200)
    })
    if (process.env.CATHUB_TEST_CLOUD_BROWSER === '1') await t.test('real settings UI reconnects and syncs on desktop and fits mobile', async () => {
      const { chromium } = await import('playwright')
      const browser = await chromium.launch()
      try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
        await context.route('**/*', route => new URL(route.request().url()).origin === a.base ? route.continue() : route.abort())
        const page = await context.newPage()
        page.setDefaultTimeout(15000)
        const errors: string[] = []
        page.on('pageerror', error => errors.push(error.message))
        await page.goto(a.base + '/#/library/' + parent.id)
        await page.getByRole('button', { name: 'Configurações', exact: true }).click()
        await page.getByRole('button', { name: 'Sincronização', exact: true }).click()
        const panel = page.locator('.personal-cloud-card')
        await panel.getByRole('button', { name: 'Sincronizar agora', exact: true }).waitFor()
        assert.equal(await panel.getByRole('button', { name: 'Sincronizar agora', exact: true }).isEnabled(), true)
        await panel.getByRole('button', { name: 'Reconectar conta', exact: true }).click()
        await panel.getByLabel('Chave pública do projeto', { exact: true }).fill(publicKey)
        await panel.getByLabel('Senha de acesso à nuvem', { exact: true }).fill('Conta-nuvem-diferente-2026')
        await panel.getByLabel('Senha mestra do cofre', { exact: true }).fill('Senha mestra incorreta 123')
        await panel.getByRole('button', { name: 'Conectar minha nuvem', exact: true }).click()
        await panel.getByRole('alert').waitFor()
        assert.equal(await panel.getByLabel('Senha mestra do cofre', { exact: true }).inputValue(), '')
        await panel.getByLabel('Senha de acesso à nuvem', { exact: true }).fill('Conta-nuvem-diferente-2026')
        await panel.getByLabel('Senha mestra do cofre', { exact: true }).fill(master)
        await panel.getByRole('button', { name: 'Conectar minha nuvem', exact: true }).click()
        await panel.getByText('Conta verificada. Use Sincronizar agora para transferir suas notas.').waitFor()
        await panel.getByRole('button', { name: 'Sincronizar agora', exact: true }).click()
        await panel.getByText(/\d+ enviada\(s\), \d+ recebida\(s\)/).waitFor()
        mkdirSync(resolve('artifacts/personal-cloud'), { recursive: true })
        await page.screenshot({ path: resolve('artifacts/personal-cloud/desktop.png'), fullPage: true })
        await page.setViewportSize({ width: 390, height: 844 })
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
        await page.screenshot({ path: resolve('artifacts/personal-cloud/mobile.png'), fullPage: true })
        assert.deepEqual(errors, [])
        const storage = await page.evaluate(() => JSON.stringify(localStorage))
        assert.equal(storage.includes(master), false)
        assert.equal(storage.includes('Conta-nuvem-diferente-2026'), false)
      } finally { await browser.close() }
    })
  } finally {
    for (const child of children) if (child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited }
    await new Promise<void>(r => fixture.close(() => r()))
    await pg.close()
    // root is an explicitly created, resolved temporary test directory.
    assert.ok(resolve(root).startsWith(resolve(tmpdir()) + '\\') || resolve(root).startsWith(resolve(tmpdir()) + '/'))
    rmSync(root, { recursive: true, force: true })
  }
})
