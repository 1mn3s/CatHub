import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { headers, csvFile } from './modules/curriculum-import/csv.js'
const row = (id = '0001', extra: object = {}) => ({
  ...Object.fromEntries(headers.map((h) => [h, ''])),
  ID: id,
  Pilar: 'Tecnologia para o Senac',
  Área: 'Programação',
  Módulo: 'Lógica',
  'Tópico / objetivo específico': 'Funções e condições',
  'Nível do módulo': 'Básico',
  Frequência: 'Semanal',
  Prioridade: 'Alta',
  'Carga sugerida (h)': '1,5',
  Status: 'Estudando',
  'Domínio (0-100)': '25',
  'Evidência de aprendizagem': 'Código',
  'Recurso base': 'https://example.com',
  'Revisão prevista': '2027-01-01',
  Observações: 'Acentos: ação, revisão',
  ...extra
})
const file = (rows: any[]) =>
  csvFile(
    headers,
    rows.map((r) => headers.map((h) => r[h]))
  )
test('importação: prévia, idempotência, conflitos, transação, 540 tópicos e backup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lm-csv-import-test-'))
  process.env.DATA_DIR = dir
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  const { db } = await import('./persistence/connection.js'),
    s = await import('./modules/curriculum-import/service.js'),
    c = await import('./modules/curriculum/service.js'),
    a = await import('./modules/assessment/service.js'),
    b = await import('./modules/backup/service.js')
  const count = () => (db.prepare('SELECT COUNT(*) n FROM curriculum_items').get() as any).n
  const apply = (key: string, csv: string, extra: object = {}) => {
    const p = s.preview('u', key, csv)
    return s.commit('u', {
      sourceKey: key,
      csv,
      token: p.token,
      confirmMapping: true,
      overwriteIds: [],
      ...extra
    })
  }
  try {
    for (const id of ['u', 'v', 'w'])
      db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id, id, 'fixture', 'date')
    let csv = file([row()]),
      p = s.preview('u', 'matrix', csv)
    assert.equal(p.summary.new, 1)
    assert.equal(count(), 0)
    assert.throws(() =>
      s.commit('u', {
        sourceKey: 'matrix',
        csv,
        token: p.token,
        overwriteIds: []
      })
    )
    assert.equal(apply('matrix', csv).imported, 1)
    assert.equal(count(), 6)
    assert.equal(apply('matrix', csv).ignored, 1)
    assert.equal(count(), 6)
    let id = (
      db
        .prepare(
          "SELECT item_id FROM curriculum_import_sources WHERE user_id='u' AND source_key='matrix'"
        )
        .get() as any
    ).item_id
    assert.equal(c.detail('u', id).estimatedMinutes, 90)
    assert.ok(c.detail('u', id).description.includes('ação, revisão'))
    assert.equal((db.prepare('SELECT COUNT(*) n FROM review_plans').get() as any).n, 0)
    csv = file([row('0001', { 'Tópico / objetivo específico': 'Objetivo atualizado' })])
    p = s.preview('u', 'matrix', csv)
    c.editItem('u', id, { title: 'Título local' })
    assert.throws(() =>
      s.commit('u', {
        sourceKey: 'matrix',
        csv,
        token: p.token,
        confirmMapping: true,
        overwriteIds: ['0001']
      })
    )
    assert.equal(apply('matrix', csv).ignored, 1)
    assert.equal(c.detail('u', id).title, 'Título local')
    assert.equal(apply('matrix', csv, { overwriteIds: ['0001'] }).updated, 1)
    assert.equal(c.detail('u', id).title, 'Objetivo atualizado')
    c.editItem('u', id, { tags: ['Minha tag'], topicType: 'activity' })
    assert.equal(s.preview('u', 'matrix', csv).summary.conflicts, 1)
    apply('matrix', csv, { overwriteIds: ['0001'] })
    assert.deepEqual(c.detail('u', id).tags, ['Minha tag'])
    assert.equal(c.detail('u', id).topicType, 'activity')
    a.override('u', id, { status: 'studying' })
    assert.equal(s.preview('u', 'matrix', csv).summary.conflicts, 1)
    apply('matrix', csv, { overwriteIds: ['0001'] })
    c.removeItem('u', id, false)
    assert.equal(s.preview('u', 'matrix', csv).rows[0].deleted, true)
    assert.equal(apply('matrix', csv).ignored, 1)
    apply('matrix', csv, { overwriteIds: ['0001'] })
    const restored = (
      db
        .prepare(
          "SELECT item_id FROM curriculum_import_sources WHERE user_id='u' AND source_key='matrix'"
        )
        .get() as any
    ).item_id
    assert.notEqual(restored, id)
    id = restored
    c.editItem('u', id, { tags: ['Minha tag'] })
    apply('matrix', csv, { overwriteIds: ['0001'] })
    const beforeParent = c.detail('u', id).parentId
    csv = file([
      row('0001', {
        Módulo: 'Novo módulo',
        'Tópico / objetivo específico': 'Objetivo atualizado'
      })
    ])
    assert.equal(apply('matrix', csv).updated, 1)
    assert.notEqual(c.detail('u', id).parentId, beforeParent)
    assert.deepEqual(c.detail('u', id).tags, ['Minha tag'])
    const lessonId = c.detail('u', id).parentId!,
      csvModule = c.detail('u', lessonId).parentId!,
      courseId = c.detail('u', csvModule).parentId!
    const localModule = c.createItem('u', {
      kind: 'module',
      parentId: courseId,
      title: 'Módulo local'
    })
    c.moveItem('u', lessonId, { parentId: localModule.id })
    c.removeItem('u', csvModule, false)
    const relocatedCount = count()
    csv = file([
      row('0001', {
        Módulo: 'Novo módulo',
        'Tópico / objetivo específico': 'Objetivo atualizado',
        Frequência: 'Diária'
      })
    ])
    assert.ok(s.preview('u', 'matrix', csv).rows[0].incoming?.parentPath.includes('Módulo local'))
    assert.equal(apply('matrix', csv).updated, 1)
    assert.equal(count(), relocatedCount)
    assert.equal(c.detail('u', lessonId).parentId, localModule.id)
    assert.equal(
      s.preview('u', 'levels', file([row('N1'), row('N2', { 'Nível do módulo': 'Avançado' })]))
        .summary.invalid,
      2
    )
    const duplicate = file([row('D'), row('D')])
    assert.equal(s.preview('u', 'dup', duplicate).summary.invalid, 2)
    assert.throws(() => apply('dup', duplicate))
    const invalid = file([row('ok'), row('bad', { 'Carga sugerida (h)': 'abc' })])
    const n = count()
    assert.throws(() => apply('invalid', invalid))
    assert.equal(count(), n)
    const result = apply('invalid', invalid, { skipInvalid: true })
    assert.equal(result.imported, 1)
    assert.equal(result.invalid, 1)
    const broken = file([row('boom', { 'Tópico / objetivo específico': 'BOOM' })])
    const before = count()
    db.exec(
      "CREATE TEMP TRIGGER fail_csv BEFORE INSERT ON curriculum_items WHEN NEW.title='BOOM' BEGIN SELECT RAISE(ABORT,'fixture'); END"
    )
    try {
      assert.throws(() => apply('broken', broken))
      assert.equal(count(), before)
      assert.equal(
        (
          db
            .prepare("SELECT COUNT(*) n FROM curriculum_import_nodes WHERE source_key='broken'")
            .get() as any
        ).n,
        0
      )
    } finally {
      db.exec('DROP TRIGGER fail_csv')
    }
    const bulk = file(
      Array.from({ length: 540 }, (_, i) => row('bulk-' + i, { Módulo: 'Módulo ' + (i % 88) }))
    )
    assert.equal(apply('bulk', bulk).imported, 540)
    assert.equal(apply('bulk', bulk).ignored, 540)
    assert.equal(
      (
        db
          .prepare(
            "SELECT COUNT(*) n FROM curriculum_import_nodes WHERE source_key='bulk' AND json_extract(path,'$[0]')='module'"
          )
          .get() as any
      ).n,
      88
    )
    assert.equal(s.preview('v', 'matrix', csv).summary.new, 1)
    assert.equal((s.sources('v') as any[]).length, 0)
    assert.ok(!JSON.stringify(s.exportTree('v')).includes('Objetivo atualizado'))
    const exported = s.exportTree('u')
    assert.ok(exported.items.some((i) => i.external?.id === '0001'))
    assert.ok(s.exportTreeCSV('u').includes('ID externo'))
    assert.ok(s.exportTreeCSV('u').includes('ação, revisão'))
    const backup = b.exportBackup('u')
    assert.equal(backup.version, 6)
    b.importBackup('w', backup)
    assert.equal(s.preview('w', 'matrix', csv).summary.ignored, 1)
    b.importBackup('u', backup)
    const scope = (
      db
        .prepare(
          "SELECT source_key FROM curriculum_import_sources WHERE user_id='u' AND source_key LIKE 'restore-%' AND external_id='0001'"
        )
        .get() as any
    ).source_key
    assert.equal(s.preview('u', scope, csv).summary.ignored, 1)
    assert.deepEqual(db.pragma('foreign_key_check'), [])
    const { createApp } = await import('./app.js')
    const app = createApp()
    for (const [path, method] of [
      ['sources', 'GET'],
      ['preview', 'POST'],
      ['commit', 'POST'],
      ['export.csv', 'GET'],
      ['export.json', 'GET']
    ])
      assert.equal((await app.request('/api/curriculum-import/' + path, { method })).status, 401)
  } finally {
    db.close()
    assert.ok(dir.startsWith(tmpdir()) && dir.includes('lm-csv-import-test-'))
    rmSync(dir, { recursive: true, force: true })
  }
})
