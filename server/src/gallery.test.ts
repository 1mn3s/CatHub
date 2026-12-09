import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { unzipSync } from 'fflate'

test('gallery: ownership, shared references, folder locks, ZIP paths, text-only backups and optional studies', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cathub-gallery-'))
  process.env.DATA_DIR = directory
  process.env.UPLOAD_DIR = join(directory, 'uploads')
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const app = createApp()
  let cookie = ''
  const request = async (path: string, method = 'GET', body?: unknown, headers?: Record<string, string>) => {
    const response = await app.request(`/api${path}`, {
      method, headers: { origin: 'http://localhost:5173', cookie, ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) })
    })
    const setCookie = response.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0]
    return response
  }
  try {
    assert.equal((await app.request('/api/gallery')).status, 401)
    const setup = await request('/auth/setup', 'POST', { username: 'gallerytester', password: 'strong-gallery-password' })
    assert.equal(setup.status, 201)
    const { user } = await setup.json()
    const folder = (await (await request('/pages', 'POST', { title: '../Aulas: CON' })).json()).page
    const form = new FormData()
    form.append('file', new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1kAAAAASUVORK5CYII=', 'base64')], 'foto.png', { type: 'image/png' }))
    const upload = await (await request('/uploads', 'POST', form)).json()
    assert.ok(upload.id)
    const assetForm = new FormData()
    assetForm.append('file', new File(['hello gallery'], 'resumo.txt'))
    const asset = await (await request('/workspace/assets', 'POST', assetForm)).json()
    assert.ok(asset.id)
    const assetUrl = `/api/workspace/assets/${asset.id}`
    const note = (await (await request('/pages', 'POST', {
      parentId: folder.id, title: 'Minha nota', content: { type: 'doc', content: [
        { type: 'image', attrs: { src: upload.url } },
        { type: 'paragraph', content: [{ type: 'text', text: 'Anexo', marks: [{ type: 'link', attrs: { href: assetUrl } }] }] }
      ] }
    })).json()).page
    await request('/pages', 'POST', { title: 'Outra nota', content: { type: 'doc', content: [{ type: 'image', attrs: { src: upload.url } }] } })
    const initial = await (await request('/gallery')).json()
    assert.equal(initial.items.length, 2)
    assert.equal(initial.items.find((item: any) => item.id === upload.id).notes.length, 2)
    const zip = await request('/gallery/download')
    assert.equal(zip.status, 200)
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
    assert.equal(Object.keys(files).length, 2)
    for (const path of Object.keys(files)) {
      assert.ok(path.startsWith('Galeria/'))
      assert.ok(!path.split('/').includes('..'))
      assert.ok(!/[<>:"\\|?*]/.test(path))
    }
    assert.ok(Object.values(files).some(bytes => Buffer.from(bytes).toString() === 'hello gallery'))
    const onlyImagesZip = await request('/gallery/download?kind=image')
    assert.equal(onlyImagesZip.status, 200)
    assert.equal(Object.keys(unzipSync(new Uint8Array(await onlyImagesZip.arrayBuffer()))).length, 1)
    const postZip = await request('/gallery/download', 'POST', { ids: [asset.id] })
    assert.equal(postZip.status, 200)
    const postFiles = unzipSync(new Uint8Array(await postZip.arrayBuffer()))
    assert.equal(Object.keys(postFiles).length, 1)
    assert.ok(Object.values(postFiles).some(bytes => Buffer.from(bytes).toString() === 'hello gallery'))
    const backup = await (await request('/backup')).json()
    assert.deepEqual(backup.uploads, [])
    assert.ok(JSON.stringify(backup.pages).includes(asset.id))
    assert.ok(JSON.stringify(backup.pages).includes(upload.id))
    const workspaceBackup = await (await request('/workspace/backup')).json()
    assert.deepEqual(workspaceBackup.binaries, {})
    assert.equal('assets/index.json' in workspaceBackup.files, false)
    await request(`/pages/${folder.id}/password`, 'POST', { password: 'gallery-folder-secret' })
    await request(`/pages/${folder.id}/lock-session`, 'POST')
    // Use the explicit session-scoped lock reset to simulate expiration as well.
    const { clearUnlockedFolders } = await import('./modules/library/folder-lock.js')
    clearUnlockedFolders()
    const lockedItems = await (await request('/gallery')).json()
    assert.equal(lockedItems.items.length, 0)
    assert.equal((await request(`/uploads/${upload.id}`, 'GET', undefined, { 'if-none-match': `"upload-${upload.id}"` })).status, 423)
    assert.equal((await request(`/workspace/assets/${asset.id}`)).status, 423)
    assert.equal(Object.keys(unzipSync(new Uint8Array(await (await request('/gallery/download')).arrayBuffer()))).length, 0)
    await request(`/pages/${folder.id}/unlock`, 'POST', { password: 'gallery-folder-secret' })
    assert.equal((await (await request('/gallery')).json()).items.length, 2)
    const plugins = await (await request('/plugins')).json()
    const studies = plugins.plugins.find((p: any) => p.id === 'studies')
    assert.equal(studies.installed, false)
    const install = await request('/plugins/studies/install', 'POST', {})
    assert.equal(install.status, 201)
    assert.equal((await install.json()).plugin.installed, true)
    assert.ok(note.id)
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other-gallery-user', 'othergallery', 'hash', 'date')
    const { listGallery } = await import('./modules/uploads/gallery.js')
    assert.equal(listGallery('other-gallery-user').length, 0)
  } finally {
    db.close()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-gallery-'))
    rmSync(directory, { recursive: true, force: true })
  }
})

