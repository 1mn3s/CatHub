import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

test('folder mirror exports nested .md notes, flashcards .md, rotates JSON backups and preserves unrelated files', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'catstudy-mirror-data-'))
  const mirrorDir = mkdtempSync(join(tmpdir(), 'catstudy-mirror-target-'))
  process.env.DATA_DIR = dataDir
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
      username: 'mirror-user',
      password: 'mirror-password-123'
    })
    assert.equal(setup.status, 201)
    cookie = setup.headers.get('set-cookie')!.split(';')[0]

    // Reject relative path and internal DATA_DIR overlap
    assert.equal(
      (await req('/backup/mirror', 'PUT', { enabled: true, targetDir: 'relative/path' })).status,
      400
    )
    assert.equal(
      (await req('/backup/mirror', 'PUT', { enabled: true, targetDir: join(dataDir, 'sub') })).status,
      400
    )

    // Create folder + nested note + root note + flashcards
    const folderRes = await req('/pages', 'POST', { title: 'Redes' })
    const folderId = (await folderRes.json()).page.id
    await req('/workspace/library', 'PATCH', { id: folderId, kind: 'folder', icon: 'folder' })

    const note1Res = await req('/pages', 'POST', {
      title: 'Protocolo TCP',
      parentId: folderId,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Handshake de 3 vias.' }] }]
      }
    })
    const note1Id = (await note1Res.json()).page.id
    await req(`/pages/${note1Id}`, 'PATCH', { tags: ['redes', 'tcp'], pinned: true })

    await req('/flashcards/batch', 'POST', {
      cards: [
        { deck: 'Redes', cardType: 'basic', front: 'Camada do IP?', back: 'Camada 3' },
        { deck: 'Redes', cardType: 'cloze', front: 'TCP usa {{c1::SYN-ACK}}.', back: 'Handshake' }
      ]
    })

    // Configure mirror targeting mirrorDir/CatHub
    const dest = join(mirrorDir, 'CatHub')
    const saveRes = await req('/backup/mirror', 'PUT', {
      enabled: true,
      targetDir: dest,
      includeNotesMd: true,
      includeFlashcardsMd: true,
      includeJsonBackup: true,
      keepBackups: 2,
      autoMinutes: 0
    })
    assert.equal(saveRes.status, 200)

    // Place an unrelated file inside notas/ to confirm mirror never deletes user files
    mkdirSync(join(dest, 'notas'), { recursive: true })
    writeFileSync(join(dest, 'notas', 'meu-arquivo-pessoal.txt'), 'nao apagar', 'utf8')

    // Run mirror
    const run1 = await req('/backup/mirror/run', 'POST')
    assert.equal(run1.status, 200)
    const run1Body = await run1.json()
    assert.equal(run1Body.ok, true)
    assert.ok(run1Body.stats.notesExported >= 1)
    assert.equal(run1Body.stats.flashcardsExported, 2)
    assert.ok(run1Body.stats.backupFile)

    const exportedNote = join(dest, 'notas', 'Redes', 'Protocolo TCP.md')
    assert.equal(existsSync(exportedNote), true)
    const noteMd = readFileSync(exportedNote, 'utf8')
    assert.match(noteMd, /title: Protocolo TCP/)
    assert.match(noteMd, /tags: \[redes, tcp\]/)
    assert.match(noteMd, /Handshake de 3 vias\./)

    const exportedFc = join(dest, 'flashcards', 'Redes.md')
    assert.equal(existsSync(exportedFc), true)
    assert.match(readFileSync(exportedFc, 'utf8'), /Q: Camada do IP\?/)
    assert.equal(existsSync(join(dest, 'flashcards', 'todos-flashcards.md')), true)
    assert.equal(existsSync(join(dest, 'notas', 'meu-arquivo-pessoal.txt')), true)

    // Delete note and re-run mirror -> old .md is pruned, unrelated file stays intact
    await req(`/pages/${note1Id}`, 'DELETE')
    // Seed 2 extra backup files to verify rotation keeps only keepBackups=2
    writeFileSync(join(dest, 'backups', 'cathub-backup-2020-01-01T00-00-00.json'), '{}', 'utf8')
    writeFileSync(join(dest, 'backups', 'cathub-backup-2020-01-02T00-00-00.json'), '{}', 'utf8')

    const run2 = await req('/backup/mirror/run', 'POST')
    assert.equal(run2.status, 200)
    const run2Body = await run2.json()
    assert.equal(run2Body.stats.notesRemoved, 1)
    assert.equal(existsSync(exportedNote), false)
    assert.equal(existsSync(join(dest, 'notas', 'meu-arquivo-pessoal.txt')), true)

    const remainingSnapshots = readdirSync(join(dest, 'backups')).filter((f) =>
      f.startsWith('cathub-backup-') && f.endsWith('.json')
    )
    assert.equal(remainingSnapshots.length, 2)

    // Verify machine info, 3-copy version history, path traversal rejection and 1-click restore
    const infoRes = await req('/backup/mirror')
    assert.equal(infoRes.status, 200)
    const infoBody = await infoRes.json()
    assert.ok(infoBody.machine?.hostname)
    assert.ok(infoBody.machine?.defaultSyncDir)
    assert.equal(infoBody.versions.length, 2)

    // Increase retention to 3 copies and run another snapshot -> 3 distinct versioned copies kept
    await req('/backup/mirror', 'PUT', {
      enabled: true,
      targetDir: dest,
      includeNotesMd: true,
      includeFlashcardsMd: true,
      includeJsonBackup: true,
      keepBackups: 3,
      autoMinutes: 0
    })
    const run3 = await req('/backup/mirror/run', 'POST')
    assert.equal(run3.status, 200)
    const run3Body = await run3.json()
    assert.equal(run3Body.versions.length, 3)

    // Path traversal must be rejected
    assert.equal(
      (await req('/backup/mirror/restore', 'POST', { filename: '../evil.json' })).status,
      400
    )

    // Restore run1's snapshot (before note1 was deleted) -> note1 returns!
    const restoreRes = await req('/backup/mirror/restore', 'POST', {
      filename: run1Body.stats.backupFile
    })
    assert.equal(restoreRes.status, 200)
    const restoreBody = await restoreRes.json()
    assert.equal(restoreBody.ok, true)
    assert.ok(restoreBody.safetyBackupFile)
    const pagesAfterRestore = (await (await req('/pages')).json()).pages as Array<{ title: string }>
    assert.ok(pagesAfterRestore.some((p) => p.title === 'Protocolo TCP'))
  } finally {
    db.close()
    assert.ok(resolve(dataDir).startsWith(resolve(tmpdir()) + sep))
    assert.ok(resolve(mirrorDir).startsWith(resolve(tmpdir()) + sep))
    rmSync(dataDir, { recursive: true, force: true })
    rmSync(mirrorDir, { recursive: true, force: true })
  }
})
