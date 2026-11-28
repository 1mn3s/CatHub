import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

test('library enhancements: recursive delete, batch pin/duplicate, metadata sync, orphan assets & task delete', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-lib-enh-test-'))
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
      username: 'lib-enh-user',
      password: 'lib-enh-password-123'
    })
    assert.equal(setup.status, 201)
    cookie = setup.headers.get('set-cookie')!.split(';')[0]

    const create = async (title: string, parentId: string | null = null, folder = false) => {
      const res = await req('/pages', 'POST', { title, parentId })
      assert.equal(res.status, 201)
      const id = (await res.json()).page.id as string
      if (folder) {
        const meta = await req('/workspace/library', 'PATCH', {
          id,
          kind: 'folder',
          icon: 'brain'
        })
        assert.equal(meta.status, 200)
      }
      return id
    }

    // 1. Batch pin & unpin
    const n1 = await create('Nota Pin 1')
    const n2 = await create('Nota Pin 2')
    assert.equal((await req('/pages/batch', 'POST', { action: 'pin', ids: [n1, n2] })).status, 200)
    assert.equal((await (await req(`/pages/${n1}`)).json()).page.pinned, true)
    assert.equal((await (await req(`/pages/${n2}`)).json()).page.pinned, true)
    assert.equal(
      (await req('/pages/batch', 'POST', { action: 'unpin', ids: [n1, n2] })).status,
      200
    )
    assert.equal((await (await req(`/pages/${n1}`)).json()).page.pinned, false)

    // 2. Recursive duplication preserves subtree and library.json metadata
    const folder = await create('Pasta Original', null, true)
    const subfolder = await create('Subpasta Original', folder, true)
    const leaf = await create('Folha Original', subfolder)

    const dupRes = await req(`/pages/${folder}/duplicate`, 'POST')
    assert.equal(dupRes.status, 201)
    const dupBody = await dupRes.json()
    assert.equal(dupBody.page.title, 'Pasta Original (cópia)')
    assert.equal(dupBody.copies.length, 3)

    const libraryMeta = await (await req('/workspace/library')).json()
    assert.equal(libraryMeta[dupBody.page.id]?.kind, 'folder')
    assert.equal(libraryMeta[dupBody.page.id]?.icon, 'brain')

    // Verify cloned subtree structure
    const allPages = (await (await req('/pages')).json()).pages as Array<{
      id: string
      parentId: string | null
      title: string
    }>
    const clonedSub = allPages.find((p) => p.parentId === dupBody.page.id)
    assert.ok(clonedSub)
    assert.equal(clonedSub.title, 'Subpasta Original')
    assert.equal(libraryMeta[clonedSub.id]?.kind, 'folder')
    const clonedLeaf = allPages.find((p) => p.parentId === clonedSub.id)
    assert.ok(clonedLeaf)
    assert.equal(clonedLeaf.title, 'Folha Original')

    // 3. Recursive delete removes folder + descendants AND prunes library.json
    const delBatch = await req('/pages/batch', 'POST', {
      action: 'delete',
      ids: [folder],
      recursive: true
    })
    assert.equal(delBatch.status, 200)
    const delBody = await delBatch.json()
    assert.equal(delBody.ids.length, 3)
    assert.equal((await req(`/pages/${folder}`)).status, 404)
    assert.equal((await req(`/pages/${subfolder}`)).status, 404)
    assert.equal((await req(`/pages/${leaf}`)).status, 404)

    const metaAfterDelete = await (await req('/workspace/library')).json()
    assert.equal(metaAfterDelete[folder], undefined)
    assert.equal(metaAfterDelete[subfolder], undefined)
    assert.equal(metaAfterDelete[dupBody.page.id]?.kind, 'folder')

    // 4. Individual DELETE ?recursive=true also deletes subtree
    const singleDel = await req(`/pages/${dupBody.page.id}?recursive=true`, 'DELETE')
    assert.equal(singleDel.status, 200)
    assert.equal((await req(`/pages/${clonedLeaf.id}`)).status, 404)

    // 5. Workspace asset orphan detection, cleanup & direct deletion
    const uploadAsset = async (name: string, bodyText: string) => {
      const form = new FormData()
      form.append('file', new File([Buffer.from(bodyText, 'utf8')], name, { type: 'application/pdf' }))
      const res = await app.request('/api/workspace/assets', {
        method: 'POST',
        headers: { origin: 'http://localhost:5173', cookie },
        body: form
      })
      assert.equal(res.status, 201)
      return (await res.json()).id as string
    }
    const usedAsset = await uploadAsset('usado.pdf', 'pdf-used-content')
    const orphanAsset = await uploadAsset('orfao.pdf', 'pdf-orphan-content')
    const directDelAsset = await uploadAsset('direto.pdf', 'pdf-direct-delete')

    await req(`/pages/${n1}`, 'PATCH', {
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'usado.pdf',
                marks: [{ type: 'link', attrs: { href: `/api/workspace/assets/${usedAsset}` } }]
              }
            ]
          }
        ]
      }
    })

    const directDel = await req(`/workspace/assets/${directDelAsset}`, 'DELETE')
    assert.equal(directDel.status, 200)
    assert.equal((await req(`/workspace/assets/${directDelAsset}`)).status, 404)

    const orphanReport = await (await req('/workspace/assets/orphans')).json()
    assert.equal(orphanReport.count, 1)
    assert.equal(orphanReport.items[0].id, orphanAsset)

    const orphanClean = await (await req('/workspace/assets/orphans', 'DELETE')).json()
    assert.equal(orphanClean.deleted, 1)
    assert.ok(orphanClean.freedBytes > 0)
    assert.equal((await req(`/workspace/assets/${orphanAsset}`)).status, 404)
    assert.equal((await req(`/workspace/assets/${usedAsset}`)).status, 200)

    // 6. Daily task deletion
    const createdTask = await req('/workspace/learning/tasks', 'POST', {
      date: '2026-11-26',
      title: 'Revisar algoritmos',
      completed: false
    })
    assert.equal(createdTask.status, 201)
    const taskId = (await createdTask.json()).id as string

    const delTask = await req(`/workspace/learning/tasks/2026-11-26/${taskId}`, 'DELETE')
    assert.equal(delTask.status, 200)
    const missingTask = await req(`/workspace/learning/tasks/2026-11-26/${taskId}`, 'DELETE')
    assert.equal(missingTask.status, 404)
  } finally {
    db.close()
    assert.ok(
      resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
        directory.includes('catstudy-lib-enh-test-')
    )
    rmSync(directory, { recursive: true, force: true })
  }
})
