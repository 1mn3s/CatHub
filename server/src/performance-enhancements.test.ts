import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

test('performance & enhancements: FTS5, backlinks, orphan uploads, ETag/304 e gzip', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-perf-test-'))
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const { UPLOAD_DIR } = await import('./config.js')
  const app = createApp()
  let cookie = ''
  const req = (path: string, init?: RequestInit) =>
    app.request(path, {
      ...init,
      headers: {
        origin: 'http://localhost:5173',
        ...(cookie ? { cookie } : {}),
        ...(init?.headers as Record<string, string> | undefined)
      }
    })
  try {
    const setup = await req('/api/auth/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'perf-user', password: 'perf-password-123' })
    })
    assert.equal(setup.status, 201)
    cookie = setup.headers.get('set-cookie')!.split(';')[0]
    // 1. Verify SQLite PRAGMAs and migration 016 indexes
    assert.equal(db.pragma('journal_mode', { simple: true }), 'wal')
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1)
    const indexes = (
      db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as Array<{ name: string }>
    ).map((r) => r.name)
    for (const expected of [
      'idx_assessment_grades_item',
      'idx_uploads_user_created',
      'idx_pages_user_pinned_updated',
      'idx_assessment_runs_user_finished',
      'idx_assessment_items_run_score',
      'idx_topic_overrides_user',
      'idx_exercise_revisions_ex_rowid'
    ]) {
      assert.ok(indexes.includes(expected), `Missing index ${expected}`)
    }

    // 2. Create target page and referencing page
    const targetRes = await req('/api/pages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Algoritmos de Grafos',
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Busca em largura e caminho mínimo com Dijkstra.' }]
            }
          ]
        }
      })
    })
    assert.equal(targetRes.status, 201)
    const target = (await targetRes.json()).page

    // FTS5 accent-insensitive search & mid-word substring fallback
    const ftsHit = await (await req('/api/pages?search=minimo')).json()
    assert.ok(ftsHit.pages.some((p: any) => p.id === target.id))
    const subHit = await (await req('/api/pages?search=jkstr')).json()
    assert.ok(subHit.pages.some((p: any) => p.id === target.id))

    // Toggle pin (should NOT corrupt FTS5 map) and update title
    await req(`/api/pages/${target.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pinned: true })
    })
    const afterPin = await (await req('/api/pages?search=Dijkstra')).json()
    assert.ok(afterPin.pages.some((p: any) => p.id === target.id))

    // 3. Backlinks endpoint
    const referrerRes = await req('/api/pages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Resumo de Estruturas',
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Veja grafos',
                  marks: [{ type: 'link', attrs: { href: `#document=${target.id}` } }]
                }
              ]
            }
          ]
        }
      })
    })
    assert.equal(referrerRes.status, 201)
    const referrer = (await referrerRes.json()).page

    const backlinks = await (await req(`/api/pages/${target.id}/backlinks`)).json()
    assert.equal(backlinks.notes.length, 1)
    assert.equal(backlinks.notes[0].id, referrer.id)

    // 4. Upload ETag/304 & Orphan cleanup
    const png1x1 = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    )
    const upload = async (name: string) => {
      const form = new FormData()
      form.append('file', new File([png1x1], name, { type: 'image/png' }))
      const res = await req('/api/uploads', { method: 'POST', body: form })
      assert.equal(res.status, 201)
      return (await res.json()) as { id: string; url: string }
    }
    const usedImg = await upload('used.png')
    const orphanImg = await upload('orphan.png')

    // Reference only usedImg in target page
    await req(`/api/pages/${target.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: {
          type: 'doc',
          content: [{ type: 'image', attrs: { src: usedImg.url, alt: 'used' } }]
        }
      })
    })

    // Verify ETag + 304 on image GET
    const imgRes = await req(`/api/uploads/${usedImg.id}`)
    assert.equal(imgRes.status, 200)
    const etag = imgRes.headers.get('etag')
    assert.ok(etag)
    assert.match(imgRes.headers.get('cache-control') || '', /immutable/)
    const notModified = await req(`/api/uploads/${usedImg.id}`, {
      headers: { 'if-none-match': etag! }
    })
    assert.equal(notModified.status, 304)

    // Verify orphan inspection & deletion
    const orphanCheck = await (await req('/api/uploads/orphans')).json()
    assert.equal(orphanCheck.count, 1)
    assert.equal(orphanCheck.items[0].id, orphanImg.id)

    const cleaned = await (await req('/api/uploads/orphans', { method: 'DELETE' })).json()
    assert.equal(cleaned.deleted, 1)
    assert.equal(existsSync(join(UPLOAD_DIR, `${orphanImg.id}.png`)), false)
    assert.equal(existsSync(join(UPLOAD_DIR, `${usedImg.id}.png`)), true)

    const afterClean = await (await req('/api/uploads/orphans')).json()
    assert.equal(afterClean.count, 0)

    // 5. Verify HTTP compression works on JSON API
    const compressedRes = await req('/api/pages', {
      headers: { 'accept-encoding': 'gzip' }
    })
    assert.equal(compressedRes.status, 200)
    assert.equal(compressedRes.headers.get('content-encoding'), 'gzip')
  } finally {
    db.close()
    assert.ok(
      resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
        directory.includes('catstudy-perf-test-')
    )
    rmSync(directory, { recursive: true, force: true })
  }
})
