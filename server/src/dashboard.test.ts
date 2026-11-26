import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('dashboard: SQL agregado, estados vazios, notas parciais, tempo, isolamento e backup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lm-dashboard-test-'))
  process.env.DATA_DIR = dir
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  const { db } = await import('./persistence/connection.js'),
    d = await import('./modules/dashboard/service.js'),
    c = await import('./modules/curriculum/service.js'),
    e = await import('./modules/exercises/service.js'),
    r = await import('./modules/assessment/service.js'),
    b = await import('./modules/backup/service.js')
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'SEGREDO_ENUNCIADO_NAO_CARREGAR' }]
      }
    ]
  }
  try {
    for (const id of ['u', 'v'])
      db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id, id, 'fixture', 'date')
    const empty = d.stats('u')
    assert.equal(empty.counts.subjects, 0)
    assert.equal(empty.counts.performedHours, 0)
    assert.equal(empty.counts.accuracy, null)
    assert.equal(empty.activity.length, 30)
    assert.equal(empty.weekly.length, 8)
    assert.equal(empty.goals.target, null)
    let parent: any = null
    const ids: any = {}
    for (const kind of ['area', 'subject', 'course', 'module', 'lesson', 'topic']) {
      parent = c.createItem('u', {
        kind,
        parentId: parent?.id || null,
        title: kind === 'area' ? 'Inglês' : kind,
        estimatedMinutes: kind === 'lesson' ? 500 : kind === 'topic' ? 60 : 0
      })
      ids[kind] = parent.id
    }
    const second = c.createItem('u', {
      kind: 'topic',
      parentId: ids.lesson,
      title: 'Segundo',
      estimatedMinutes: 120
    })
    c.editItem('u', ids.topic, { status: 'mastered', priority: 'urgent' })
    c.editItem('u', second.id, { status: 'studying' })
    const p = {
      title: 'Questão',
      contextId: ids.lesson,
      type: 'choice',
      prompt: doc,
      expected: doc,
      solution: doc,
      options: ['A', 'B'],
      correctIndex: 0,
      difficulty: 'beginner',
      tags: [],
      source: '',
      topicIds: [ids.topic]
    }
    const q = e.save('u', p)
    e.attempt('u', q.id, { answer: doc, selection: 0, seconds: 60 })
    e.attempt('u', q.id, { answer: doc, selection: 1, seconds: 120 })
    const opened = e.save('u', { ...p, type: 'essay' })
    const attempt = e.attempt('u', opened.id, { answer: doc, seconds: 30 })
    d.session('u', {
      contextId: ids.subject,
      minutes: 30,
      note: 'Estudo adicional',
      studiedAt: new Date().toISOString()
    })
    const plan = r.schedule('u', ids.topic) as any
    db.prepare('UPDATE review_plans SET due=? WHERE id=?').run(r.plus(r.day('u'), -1), plan.id)
    let stats = d.stats('u')
    assert.equal(stats.counts.subjects, 1)
    assert.equal(stats.counts.topics, 2)
    assert.equal(stats.counts.mastered, 1)
    assert.equal(stats.counts.studying, 1)
    assert.equal(stats.counts.plannedHours, 3)
    assert.equal(stats.counts.answered, 3)
    assert.equal(stats.exerciseProgress.completed, 1)
    assert.equal(stats.exerciseProgress.records.length, 2)
    assert.equal(
      stats.exerciseProgress.daily.reduce((sum: number, row: any) => sum + row.count, 0),
      2
    )
    assert.equal(stats.counts.accuracy, 50)
    assert.equal(stats.counts.pendingCorrections, 1)
    assert.equal(stats.counts.incorrectQuestions, 1)
    assert.equal(stats.counts.reviewsOverdue, 1)
    assert.equal(stats.areas[0].total, 2)
    assert.equal(stats.languages[0].mastered, 1)
    assert.ok(Math.abs(stats.counts.performedHours - (30 * 60 + 210) / 3600) < 0.000001)
    assert.equal(stats.distribution[0].title, 'subject')
    assert.equal(stats.agenda.length, 7)
    assert.equal(stats.activity.at(-1)?.count > 0, true)
    assert.ok(!JSON.stringify(stats).includes('SEGREDO_ENUNCIADO'))
    e.correct('u', attempt.id, {
      assessment: 'partial',
      status: 'review',
      detail: doc,
      where: '',
      why: '',
      how: doc
    })
    assert.equal(d.stats('u').counts.pendingCorrections, 0)
    assert.equal(d.stats('u').counts.accuracy, 50)
    d.goal('u', { month: stats.today.slice(0, 7), minutes: 60, exercises: 10 })
    d.record('u', {
      kind: 'project',
      title: 'Projeto real',
      status: 'active',
      source: 'Local'
    })
    d.record('u', {
      kind: 'certification',
      title: 'Certificação planejada',
      status: 'planned',
      source: ''
    })
    assert.equal(d.stats('u').records.length, 2)
    assert.equal(d.stats('u').goals.target.minutes, 60)
    assert.equal(d.stats('v').counts.answered, 0)
    assert.equal(d.stats('v').records.length, 0)
    assert.throws(() =>
      d.session('v', {
        contextId: ids.subject,
        minutes: 20,
        note: '',
        studiedAt: new Date().toISOString()
      })
    )
    assert.throws(() => d.goal('u', { month: '2026-99', minutes: -1, exercises: 1 }))
    assert.throws(() =>
      d.session('u', {
        contextId: null,
        minutes: 2,
        note: '',
        studiedAt: '2099-01-01'
      })
    )
    const backup = b.exportBackup('u')
    assert.equal(backup.version, 6)
    b.importBackup('u', backup)
    stats = d.stats('u')
    assert.equal(stats.records.length, 4)
    assert.equal(stats.counts.answered, 6)
    assert.equal(stats.goals.target.minutes, 60)
    const { createApp } = await import('./app.js')
    const app = createApp()
    for (const [path, method] of [
      ['stats', 'GET'],
      ['sessions', 'POST'],
      ['goals', 'PUT'],
      ['records', 'POST']
    ])
      assert.equal((await app.request('/api/dashboard/' + path, { method })).status, 401)
    assert.deepEqual(db.pragma('foreign_key_check'), [])
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
