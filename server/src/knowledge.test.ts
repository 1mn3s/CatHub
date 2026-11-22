import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('Knowledge Core: isolation, conflicts, retention, recovery, subtree and backup rollback', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'knowledge-'))
  process.env.DATA_DIR = dir
  const { db } = await import('./persistence/connection.js')
  const lib = await import('./modules/library/service.js')
  const k = await import('./modules/knowledge/service.js')
  const uploads = await import('./modules/uploads/service.js')
  const repo = await import('./modules/knowledge/repository.js')
  const { exportBackup, importBackup } = await import('./modules/backup/service.js')
  try {
    for (const id of ['a', 'b'])
      db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id, id, 'hash', '2026-01-01')
    const p = lib.addPage('a', { title: 'Original' }),
      child = lib.addPage('a', { title: 'Child', parentId: p.id }),
      grand = lib.addPage('a', { title: 'Grand', parentId: child.id })
    const image=await uploads.saveImage('a',new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')],'fixture.png',{type:'image/png'}))
    lib.editPage(child.id,'a',{content:{type:'doc',content:[{type:'image',attrs:{src:image.url}}]}})
    const r = k.manual('a', p.id, p.updatedAt)
    assert.equal(k.manual('a', p.id, p.updatedAt), r)
    assert.throws(() => k.history('b', p.id))
    assert.throws(() => k.manual('b', p.id, p.updatedAt))
    const edited = lib.editPage(p.id, 'a', { title: 'Changed', expectedUpdatedAt: p.updatedAt })
    assert.throws(() => k.restoreRevision('a', p.id, r, p.updatedAt))
    assert.throws(() => lib.editPage(p.id, 'a', { title: 'Stale', expectedUpdatedAt: p.updatedAt }))
    db.exec(
      `CREATE TRIGGER reject_restore BEFORE UPDATE ON pages BEGIN SELECT RAISE(ABORT,'fixture'); END;`
    )
    const before = k.history('a', p.id).length
    assert.throws(() => k.restoreRevision('a', p.id, r, edited.updatedAt))
    assert.equal(k.history('a', p.id).length, before)
    assert.equal(lib.requirePage(p.id, 'a').title, 'Changed')
    db.exec('DROP TRIGGER reject_restore')
    const restored = k.restoreRevision('a', p.id, r, edited.updatedAt)
    assert.equal(restored.id, p.id)
    assert.equal(restored.title, 'Original')
    assert.ok(k.history('a', p.id).some((r) => r.title === 'Changed'))
    for (let i = 0; i < 40; i++) {
      const p = lib.editPage(restored.id, 'a', { title: `Version ${i}` })
      k.manual('a', p.id, p.updatedAt)
    }
    assert.ok(k.history('a', p.id).length <= 30)
    k.trashPage('a', p.id)
    assert.equal(lib.searchPages('a').length, 0)
    assert.equal(k.trashList('a').length, 3)
    assert.throws(() => k.recoverTrash('b', p.id))
    assert.throws(() => k.purge('a', p.id, 'yes'))
    assert.ok(uploads.readImage(image.id,'a').bytes.length>0)
    const backup = exportBackup('a')
    assert.equal(backup.knowledge.trash.length, 3)
    importBackup('b', backup)
    assert.equal(k.trashList('b').length, 3)
    k.recoverTrash('a', child.id)
    assert.equal(lib.requirePage(grand.id, 'a').parent_id, child.id)
    assert.equal(lib.requirePage(p.id, 'a').id, p.id)
    const count = repo.allPages('b').length
    assert.throws(() =>
      importBackup('b', {
        ...backup,
        knowledge: { ...backup.knowledge, trash: [{ pageId: 'missing' }] }
      })
    )
    assert.equal(repo.allPages('b').length, count)
    k.trashPage('a', p.id)
    k.purge('a', p.id, 'EXCLUIR')
    assert.equal(repo.allPages('a').length, 0)
    assert.ok(uploads.readImage(image.id,'a').bytes.length>0)
    assert.equal(
      (
        db.prepare('SELECT COUNT(*) n FROM page_revisions WHERE user_id=?').get('a') as {
          n: number
        }
      ).n,
      0
    )
    assert.deepEqual(db.pragma('foreign_key_check'), [])
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
