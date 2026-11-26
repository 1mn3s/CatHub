import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('avaliações: pontuação, snapshots, prazo, evidências, repetição e revisões', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lm-assessment-test-'))
  process.env.DATA_DIR = dir
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  const { db } = await import('./persistence/connection.js'),
    s = await import('./modules/assessment/service.js'),
    c = await import('./modules/curriculum/service.js'),
    e = await import('./modules/exercises/service.js'),
    b = await import('./modules/backup/service.js')
  const doc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Teste' }] }]
  }
  try {
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u', 'u', 'fixture', 'date')
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('v', 'v', 'fixture', 'date')
    let parent: any = null
    const nodes: any = {}
    for (const kind of ['area', 'subject', 'course', 'module', 'lesson', 'topic']) {
      parent = c.createItem('u', {
        kind,
        title: kind,
        parentId: parent?.id || null
      })
      nodes[kind] = parent.id
    }
    const payload = {
      title: 'Q',
      contextId: nodes.lesson,
      type: 'choice',
      prompt: doc,
      expected: doc,
      solution: doc,
      options: ['A', 'B'],
      correctIndex: 0,
      difficulty: 'beginner',
      tags: ['tag'],
      source: '',
      topicIds: [nodes.topic]
    }
    const questions = [
      e.save('u', payload),
      e.save('u', payload),
      e.save('u', payload),
      e.save('u', { ...payload, type: 'essay' })
    ]
    const template = s.create('u', {
      title: 'Prova',
      contextId: nodes.module,
      count: 4,
      minutes: null,
      questionIds: questions.map((q) => q.id)
    })
    assert.throws(() =>
      s.create('v', {
        title: 'X',
        contextId: nodes.module,
        count: 1,
        minutes: null
      })
    )
    assert.throws(() =>
      s.create('u', {
        title: 'X',
        contextId: nodes.module,
        count: 5,
        minutes: null
      })
    )
    let first = s.start('u', template.id)
    assert.equal(first.items[0].question.correctIndex, undefined)
    assert.equal(first.items[0].question.expected, undefined)
    e.save('u', { ...payload, correctIndex: 1 }, questions[0].id)
    for (const i of first.items) s.answer('u', first.id, i.id, { content: doc, selection: 0 })
    first = s.finish('u', first.id)
    assert.equal(first.summary.percent, 75)
    assert.equal(first.summary.pending, 1)
    assert.equal(first.summary.passed, false)
    assert.equal(first.items[0].question.correctIndex, 0)
    assert.equal(s.finish('u', first.id).finished_at, first.finished_at)
    assert.throws(() => s.answer('u', first.id, first.items[0].id, { content: doc, selection: 1 }))
    assert.throws(() => s.getRun('v', first.id))
    assert.throws(() => s.grade('u', first.id, first.items[0].id, { score: 1, feedback: '' }))
    first = s.grade('u', first.id, first.items[3].id, {
      score: 1,
      feedback: 'Avaliada'
    })
    assert.equal(first.summary.percent, 100)
    assert.equal(s.dashboard('u').upcoming.length, 1)
    assert.equal(c.detail('u', nodes.topic).status, 'review')
    let second = s.start('u', template.id)
    for (const [index, i] of second.items.entries())
      s.answer('u', second.id, i.id, {
        content: doc,
        selection: index === 0 ? 1 : 0
      })
    s.finish('u', second.id)
    s.grade('u', second.id, second.items[3].id, { score: 1, feedback: '' })
    assert.equal(c.detail('u', nodes.topic).status, 'mastered')
    assert.equal(s.dashboard('u').upcoming.length, 1)
    s.override('u', nodes.topic, { status: 'paused' })
    s.grade('u', second.id, second.items[3].id, {
      score: 1,
      feedback: 'Reavaliação'
    })
    assert.equal(c.detail('u', nodes.topic).status, 'paused')
    const timed = s.create('u', {
      title: 'Tempo',
      contextId: nodes.subject,
      count: 1,
      minutes: 1
    })
    const timedRun = s.start('u', timed.id)
    db.prepare('UPDATE assessment_runs SET deadline=? WHERE id=?').run(
      '2000-01-01T00:00:00Z',
      timedRun.id
    )
    assert.equal(s.getRun('u', timedRun.id).summary.percent, 0)
    assert.equal(s.plus('2028-02-28', 1), '2028-02-29')
    assert.equal(s.plus('2026-12-31', 1), '2027-01-01')
    assert.throws(() => s.configure('u', { intervals: [7, 1], timezone: 'UTC' }))
    s.configure('u', { intervals: [1, 7, 30, 90], timezone: 'UTC' })
    const plan = s.schedule('u', nodes.topic) as any
    assert.equal((s.schedule('u', nodes.topic) as any).id, plan.id)
    db.prepare('UPDATE review_plans SET due=? WHERE id=?').run(s.plus(s.day('u'), 1), plan.id)
    assert.throws(() => s.completeReview('u', plan.id, { eventId: 'early-review', result: 80 }))
    const today = s.day('u')
    db.prepare('UPDATE review_plans SET due=?,anchor=? WHERE id=?').run(today, today, plan.id)
    const event = s.completeReview('u', plan.id, {
      eventId: 'review-event-1',
      result: 90
    }) as any
    assert.equal(event.next_due, s.plus(today, 7))
    assert.deepEqual(
      s.completeReview('u', plan.id, { eventId: 'review-event-1', result: 90 }),
      event
    )
    assert.equal((db.prepare('SELECT COUNT(*) n FROM review_events').get() as any).n, 1)
    db.prepare('UPDATE review_plans SET due=? WHERE id=?').run(today, plan.id)
    const failed = s.completeReview('u', plan.id, {
      eventId: 'review-event-2',
      result: 20
    }) as any
    assert.equal(failed.next_due, s.plus(today, 1))
    assert.equal(s.dashboard('u').evolution[0].points.length, 3)
    const backup = b.exportBackup('u')
    assert.equal(backup.version, 6)
    b.importBackup('u', backup)
    assert.equal(s.templates('u').length, 4)
    assert.equal(s.dashboard('u').history.length, 6)
    assert.deepEqual(db.pragma('foreign_key_check'), [])
    const { createApp } = await import('./app.js')
    const app = createApp()
    for (const [path, method] of [
      ['/learning/dashboard', 'GET'],
      ['/learning/assessments', 'POST'],
      ['/learning/runs/x', 'GET'],
      ['/learning/runs/x/finish', 'POST'],
      ['/learning/reviews', 'POST'],
      ['/learning/settings', 'PUT']
    ])
      assert.equal((await app.request('/api' + path, { method })).status, 401)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
