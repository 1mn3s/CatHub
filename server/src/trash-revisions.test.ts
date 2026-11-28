import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

test('trash, page revisions, knowledge graph and inline PDF assets work with isolation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-trash-rev-test-'))
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const app = createApp()
  let cookie = ''

  const req = (path: string, method = 'GET', data?: unknown) =>
    app.request(`/api${path}`, {
      method,
      headers: {
        origin: 'http://localhost:5173',
        ...(cookie ? { cookie } : {}),
        ...(data !== undefined ? { 'content-type': 'application/json' } : {})
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {})
    })

  try {
    const setup = await req('/auth/setup', 'POST', {
      username: 'rev-user',
      password: 'rev-password-123'
    })
    assert.equal(setup.status, 201)
    cookie = setup.headers.get('set-cookie')!.split(';')[0]

    // 1. Create two notes with wikilink
    const p1 = (await (await req('/pages', 'POST', { title: 'Nota Alfa' })).json()).page
    const p2 = (
      await (
        await req('/pages', 'POST', {
          title: 'Nota Beta',
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'Link para Alfa',
                    marks: [{ type: 'link', attrs: { href: `#document=${p1.id}` } }]
                  }
                ]
              }
            ]
          }
        })
      ).json()
    ).page

    // 2. Knowledge graph detects wikilink edge
    const graphRes = await req('/graph')
    assert.equal(graphRes.status, 200)
    const graph = await graphRes.json()
    assert.ok(
      graph.edges.some(
        (e: { source: string; target: string; kind: string }) =>
          e.source === p2.id && e.target === p1.id && e.kind === 'wikilink'
      )
    )

    // 3. Manual revision + edit + restore
    const rev1Res = await req(`/pages/${p1.id}/revisions`, 'POST')
    assert.equal(rev1Res.status, 201)
    const rev1 = (await rev1Res.json()).revision

    await req(`/pages/${p1.id}`, 'PATCH', {
      title: 'Nota Alfa Editada',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Novo conteúdo' }] }]
      }
    })
    const listRevs = (await (await req(`/pages/${p1.id}/revisions`)).json()).revisions
    assert.ok(listRevs.length >= 1)

    const restoreRev = await req(`/pages/${p1.id}/revisions/${rev1.id}/restore`, 'POST')
    assert.equal(restoreRev.status, 200)
    const restoredPage = (await restoreRev.json()).page
    assert.equal(restoredPage.title, 'Nota Alfa')

    // 4. Soft delete moves page to trash, hides from /pages, and restores cleanly
    const delRes = await req(`/pages/${p2.id}`, 'DELETE')
    assert.equal(delRes.status, 200)
    assert.equal((await req(`/pages/${p2.id}`)).status, 404)

    const trashList = (await (await req('/trash')).json()).items as Array<{ id: string }>
    assert.ok(trashList.some((i) => i.id === p2.id))

    const restoreRes = await req(`/trash/${p2.id}/restore`, 'POST')
    assert.equal(restoreRes.status, 200)
    assert.equal((await req(`/pages/${p2.id}`)).status, 200)

    // Delete again and purge
    await req(`/pages/${p2.id}`, 'DELETE')
    assert.equal((await req(`/trash/${p2.id}`, 'DELETE')).status, 200)
    assert.equal((await req(`/trash/${p2.id}/restore`, 'POST')).status, 404)

    // 5. Inline safe preview for PDF vs attachment forced for HTML
    const uploadAsset = async (name: string, mime: string) => {
      const form = new FormData()
      form.append('file', new File([Buffer.from('sample', 'utf8')], name, { type: mime }))
      const res = await app.request('/api/workspace/assets', {
        method: 'POST',
        headers: { origin: 'http://localhost:5173', cookie },
        body: form
      })
      assert.equal(res.status, 201)
      return (await res.json()).id as string
    }
    const pdfId = await uploadAsset('apostila.pdf', 'application/pdf')
    const htmlId = await uploadAsset('unsafe.html', 'text/html')

    const pdfInline = await req(`/workspace/assets/${pdfId}?inline=1`)
    assert.equal(pdfInline.status, 200)
    assert.equal(pdfInline.headers.get('content-type'), 'application/pdf')
    assert.match(pdfInline.headers.get('content-disposition') || '', /^inline;/)

    const htmlInline = await req(`/workspace/assets/${htmlId}?inline=1`)
    assert.equal(htmlInline.status, 200)
    assert.equal(htmlInline.headers.get('content-type'), 'application/octet-stream')
    assert.match(htmlInline.headers.get('content-disposition') || '', /^attachment;/)

    // 6. Asset referenced by a trashed page must NOT be reported as orphan until purged
    const trashedOwner = (
      await (
        await req('/pages', 'POST', {
          title: 'Com PDF',
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'apostila.pdf',
                    marks: [{ type: 'link', attrs: { href: `/api/workspace/assets/${pdfId}` } }]
                  }
                ]
              }
            ]
          }
        })
      ).json()
    ).page
    assert.equal((await req(`/pages/${trashedOwner.id}`, 'DELETE')).status, 200)
    const orphansWhileTrashed = await (await req('/workspace/assets/orphans')).json()
    assert.equal(
      orphansWhileTrashed.items.some((i: { id: string }) => i.id === pdfId),
      false
    )
    assert.equal((await req(`/trash/${trashedOwner.id}`, 'DELETE')).status, 200)
    const orphansAfterPurge = await (await req('/workspace/assets/orphans')).json()
    assert.equal(
      orphansAfterPurge.items.some((i: { id: string }) => i.id === pdfId),
      true
    )
  } finally {
    db.close()
    assert.ok(
      resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
        directory.includes('catstudy-trash-rev-test-')
    )
    rmSync(directory, { recursive: true, force: true })
  }
})
