import { test } from 'node:test'
import { APP_VERSION } from './version.js'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

test('contratos V1 após modularização, com SQLite e arquivos temporários', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'lm-study-v2-test-'))
  // Import dinâmico: o banco real nunca é aberto por este teste.
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  process.env.COOKIE_SECURE = 'false'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const app = createApp()
  let cookie = ''
  const request = async (path: string, method = 'GET', data?: unknown, authenticated = true) =>
    app.request(`/api${path}`, {
      method,
      headers: {
        origin: 'http://localhost:5173',
        ...(authenticated && cookie ? { cookie } : {}),
        ...(data !== undefined ? { 'content-type': 'application/json' } : {})
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {})
    })
  let parentId = '',
    childId = '',
    imageId = ''
  try {
    await t.test('saúde, proteção, origem e primeiro acesso', async () => {
      const health = await request('/health')
      assert.equal((await health.json()).version, APP_VERSION)
      assert.equal((await request('/pages')).status, 401)
      assert.equal((await request('/auth/status')).status, 200)
      assert.equal((await request('/auth/status').then((r) => r.json())).setupNeeded, true)
      assert.equal(
        (
          await app.request('/api/auth/setup', {
            method: 'POST',
            headers: { origin: 'https://invalid.example' }
          })
        ).status,
        403
      )
      assert.equal(
        (await request('/auth/setup', 'POST', { username: 'fixture', password: 'short' })).status,
        400
      )
      const setup = await request('/auth/setup', 'POST', {
        username: 'fixture',
        password: 'fixture-password-123'
      })
      assert.equal(setup.status, 201)
      const header = setup.headers.get('set-cookie')!
      assert.match(header, /HttpOnly/i)
      assert.match(header, /SameSite=Strict/i)
      cookie = header.split(';')[0]
      assert.equal(
        (
          await request('/auth/setup', 'POST', {
            username: 'fixture',
            password: 'fixture-password-123'
          })
        ).status,
        409
      )
      assert.equal((await request('/pages').then((r) => r.json())).pages.length, 0)
    })
    await t.test('páginas, editor JSON, tags, busca, hierarquia e Markdown', async () => {
      const parent = await request('/pages', 'POST', { title: 'Curso fixture' }).then((r) =>
        r.json()
      )
      parentId = parent.page.id
      childId = (
        await request('/pages', 'POST', { title: 'Aula fixture', parentId }).then((r) => r.json())
      ).page.id
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Texto preservado', marks: [{ type: 'bold' }] }]
          }
        ]
      }
      const edited = await request(`/pages/${childId}`, 'PATCH', {
        content,
        tags: ['SQLite', 'SQLite'],
        pinned: true
      })
      assert.equal(edited.status, 200)
      assert.deepEqual((await edited.json()).page.content, content)
      assert.equal(
        (await request('/pages?search=preservado&tag=sqlite').then((r) => r.json())).pages[0].id,
        childId
      )
      assert.equal(
        (await request(`/pages/${parentId}`, 'PATCH', { parentId: childId })).status,
        400
      )
      assert.equal(
        (await request(`/pages/${childId}`, 'PATCH', { content: { type: 'script' } })).status,
        400
      )
      assert.match(
        await request(`/pages/${childId}/markdown`).then((r) => r.text()),
        /\*\*Texto preservado\*\*/
      )
      assert.ok(
        (await request('/tags').then((r) => r.json())).tags.some(
          (tag: { name: string }) => tag.name === 'SQLite'
        )
      )
    })
    await t.test('organização em lote é atômica e preserva a hierarquia', async () => {
      const create = async (title: string, parentId: string | null = null) =>
        (await request('/pages', 'POST', { title, parentId }).then((r) => r.json())).page
          .id as string
      const folder = await create('Pasta lote')
      const nested = await create('Subpasta lote', folder)
      const note = await create('Nota lote', nested)
      const target = await create('Destino lote')
      const first = await create('Primeira nota lote')
      const second = await create('Segunda nota lote')
      assert.equal(
        (
          await request('/pages/batch', 'POST', {
            action: 'move',
            ids: [first, 'missing'],
            parentId: target
          })
        ).status,
        404
      )
      assert.equal((await request(`/pages/${first}`).then((r) => r.json())).page.parentId, null)
      assert.equal(
        (
          await request('/pages/batch', 'POST', {
            action: 'move',
            ids: [first, folder],
            parentId: nested
          })
        ).status,
        400
      )
      assert.equal((await request(`/pages/${first}`).then((r) => r.json())).page.parentId, null)
      assert.equal(
        (
          await request('/pages/batch', 'POST', {
            action: 'move',
            ids: [folder, nested],
            parentId: target
          })
        ).status,
        200
      )
      assert.equal((await request(`/pages/${folder}`).then((r) => r.json())).page.parentId, target)
      assert.equal((await request(`/pages/${nested}`).then((r) => r.json())).page.parentId, folder)
      assert.equal(
        (await request('/pages/batch', 'POST', { action: 'delete', ids: [first, 'missing'] }))
          .status,
        404
      )
      assert.equal((await request(`/pages/${first}`)).status, 200)
      assert.equal(
        (await request('/pages/batch', 'POST', { action: 'delete', ids: [folder, second, folder] }))
          .status,
        200
      )
      assert.equal((await request(`/pages/${folder}`)).status, 404)
      assert.equal((await request(`/pages/${second}`)).status, 404)
      assert.equal((await request(`/pages/${nested}`).then((r) => r.json())).page.parentId, null)
      assert.equal((await request(`/pages/${note}`).then((r) => r.json())).page.parentId, nested)
      assert.equal(
        (await request('/pages/batch', 'POST', { action: 'move', ids: [], parentId: target }))
          .status,
        400
      )
      assert.equal(
        (await request('/pages/batch', 'POST', { action: 'move', ids: [first] })).status,
        400
      )
      assert.equal(
        (await request('/pages/batch', 'POST', { action: 'delete', ids: [first] }, false)).status,
        401
      )
      await request('/pages/batch', 'POST', {
        action: 'delete',
        ids: [first, nested, note, target]
      })
    })
    await t.test('imagens protegidas, upload e referência no conteúdo', async () => {
      const form = new FormData()
      form.append(
        'file',
        new File(
          [
            Buffer.from(
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
              'base64'
            )
          ],
          'fixture.png',
          { type: 'image/png' }
        )
      )
      const uploaded = await app.request('/api/uploads', {
        method: 'POST',
        headers: { cookie, origin: 'http://localhost:5173' },
        body: form
      })
      assert.equal(uploaded.status, 201)
      imageId = (await uploaded.json()).id
      assert.equal((await request(`/uploads/${imageId}`, 'GET', undefined, false)).status, 401)
      assert.equal((await request(`/uploads/${imageId}`)).headers.get('content-type'), 'image/png')
      assert.equal(
        (
          await request(`/pages/${childId}`, 'PATCH', {
            content: {
              type: 'doc',
              content: [{ type: 'image', attrs: { src: `/api/uploads/${imageId}` } }]
            }
          })
        ).status,
        200
      )
    })
    await t.test('backup preserva hierarquia, tags e links sem copiar arquivos da galeria', async () => {
      const backup = await request('/backup').then((r) => r.json())
      assert.equal(backup.version, 6)
      assert.equal(backup.uploads.length, 0)
      const imported = await request('/backup/import', 'POST', backup)
      assert.equal(imported.status, 200)
      assert.equal((await imported.json()).importedPages, 2)
      const pages = (await request('/pages').then((r) => r.json())).pages
      assert.equal(pages.length, 4)
      const copy = pages.find(
        (page: { title: string; id: string }) =>
          page.title === 'Aula fixture' && page.id !== childId
      )
      assert.notEqual(copy.parentId, parentId)
      assert.deepEqual(copy.tags, ['SQLite'])
      const restored = (await request(`/pages/${copy.id}`).then((r) => r.json())).page
      const src = restored.content.content[0].attrs.src
      assert.equal(src, `/api/uploads/${imageId}`)
      assert.equal((await app.request(src, { headers: { cookie } })).status, 200)
      assert.equal((await request('/stats').then((r) => r.json())).attachments, 1)
      const filesBefore = readdirSync(join(directory, 'uploads')).sort()
      backup.pages[0].parentId = backup.pages[0].id
      assert.equal((await request('/backup/import', 'POST', backup)).status, 400)
      assert.deepEqual(readdirSync(join(directory, 'uploads')).sort(), filesBefore)
      assert.equal((await request('/pages').then((r) => r.json())).pages.length, 4)
    })
    await t.test('isolamento por usuário e exclusão preserva filhas', async () => {
      db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other', 'other', 'fixture', '2026-01-01')
      db.prepare('INSERT INTO pages (id,user_id,parent_id,title,content_json,plain_text,tags_json,pinned,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(
        'private',
        'other',
        null,
        'Private',
        '{"type":"doc"}',
        '',
        '[]',
        0,
        '2026-01-01',
        '2026-01-01'
      )
      assert.equal((await request('/pages/private')).status, 404)
      assert.equal((await request('/pages/private', 'PATCH', { title: 'Changed' })).status, 404)
      assert.equal((await request('/pages/private', 'DELETE')).status, 404)
      assert.equal((await request(`/pages/${parentId}`, 'DELETE')).status, 200)
      assert.equal((await request(`/pages/${childId}`).then((r) => r.json())).page.parentId, null)
    })
    await t.test('logout invalida sessão; login recupera biblioteca', async () => {
      assert.equal((await request('/auth/logout', 'POST')).status, 200)
      assert.equal((await request('/pages')).status, 401)
      assert.equal(
        (await request('/auth/login', 'POST', { username: 'fixture', password: 'wrong' })).status,
        401
      )
      const login = await request('/auth/login', 'POST', {
        username: 'fixture',
        password: 'fixture-password-123'
      })
      assert.equal(login.status, 200)
      cookie = login.headers.get('set-cookie')!.split(';')[0]
      assert.equal((await request('/pages')).status, 200)
      assert.equal((await request('/unknown')).status, 404)
    })
    await t.test('aparência persiste no workspace do usuário', async () => {
      const initial = await request('/workspace/appearance')
      assert.equal(initial.status, 200)
      assert.deepEqual(await initial.json(), { settings: null })
      assert.equal((await request('/workspace/appearance', 'PUT', ['invalid'])).status, 400)
      const saved = {
        presetId: 'tokyo-night',
        customColors: { accent: '#38bdf8', bg: '#10121c' }
      }
      const put = await request('/workspace/appearance', 'PUT', { settings: saved })
      assert.equal(put.status, 200)
      const loaded = await request('/workspace/appearance')
      assert.equal(loaded.status, 200)
      assert.deepEqual(await loaded.json(), { settings: saved })
    })
  } finally {
    db.close()
    // Somente o diretório temporário criado acima pode ser removido.
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep))
    assert.ok(directory.includes('lm-study-v2-test-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
