import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('exercícios: revisões, avaliação objetiva/manual, correções, propriedade e backup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lm-exercise-test-'))
  process.env.DATA_DIR = dir
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  const { db } = await import('./persistence/connection.js')
  const s = await import('./modules/exercises/service.js')
  const b = await import('./modules/backup/service.js')
  const { createApp } = await import('./app.js')
  const doc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Resposta' }] }]
  }
  try {
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u', 'u', 'fixture', 'date')
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('v', 'v', 'fixture', 'date')
    const payload = {
      title: 'Questão',
      contextId: null,
      type: 'choice',
      prompt: doc,
      expected: doc,
      solution: doc,
      options: ['A', 'B'],
      correctIndex: 1,
      difficulty: 'beginner',
      tags: [],
      source: 'Livro',
      topicIds: []
    }
    const q = s.save('u', payload)
    const a = s.attempt('u', q.id, { answer: doc, selection: 0, seconds: 12 })
    assert.equal(a.result, 'incorrect')
    s.save('u', { ...payload, title: 'Editada', correctIndex: 0 }, q.id)
    assert.equal(s.attempts('u', q.id)[0].question.correctIndex, 1)
    assert.equal(s.attempt('u', q.id, { answer: doc, selection: 0, seconds: 3 }).result, 'correct')
    assert.equal(s.attempts('u', q.id).length, 2)
    for (const type of ['short', 'essay', 'code', 'math', 'image']) {
      const open = s.save('u', { ...payload, type })
      assert.equal(s.attempt('u', open.id, { answer: doc, seconds: 1 }).result, 'manual')
    }
    const tf = s.save('u', { ...payload, type: 'boolean', correctIndex: 0 })
    assert.equal(s.attempt('u', tf.id, { answer: doc, selection: 0, seconds: 0 }).result, 'correct')
    s.correct('u', a.id, {
      assessment: 'incorrect',
      status: 'review',
      detail: doc,
      where: 'conceito',
      why: 'confusão',
      how: doc
    })
    s.correct('u', a.id, {
      assessment: 'correct',
      status: 'mastered',
      detail: doc,
      where: '',
      why: '',
      how: doc
    })
    assert.equal(s.attempts('u', q.id).at(-1).corrections.length, 2)
    assert.ok(s.errors('u').length)
    assert.throws(() => s.question('v', q.id))
    assert.throws(() => s.attempt('v', q.id, { answer: doc, seconds: 0 }))
    assert.throws(() => s.correct('v', a.id, {}))
    assert.throws(() => s.save('u', { ...payload, prompt: { type: 'script' } }))
    assert.throws(() => s.attempt('u', q.id, { answer: doc, selection: 8, seconds: 0 }))
    const backup = b.exportBackup('u')
    b.importBackup('u', backup)
    assert.equal(s.list('u').length, 14)
    s.archive('u', q.id)
    assert.throws(() => s.attempt('u', q.id, { answer: doc, selection: 0, seconds: 0 }))
    assert.equal(s.attempts('u', q.id).length, 2)
    const app = createApp()
    for (const [path, method] of [
      ['/exercises', 'GET'],
      ['/exercises', 'POST'],
      ['/exercises/' + q.id, 'GET'],
      ['/exercises/' + q.id, 'PUT'],
      ['/exercises/' + q.id, 'DELETE'],
      ['/exercises/' + q.id + '/attempts', 'GET'],
      ['/exercises/' + q.id + '/attempts', 'POST'],
      ['/exercises/attempts/' + a.id + '/corrections', 'POST'],
      ['/exercises/errors', 'GET']
    ])
      assert.equal((await app.request('/api' + path, { method })).status, 401)
    const { createSession } = await import('./modules/auth/repository.js')
    const cookie = 'lmsh_session=' + createSession('u')
    assert.equal((await app.request('/api/exercises/' + q.id, { headers: { cookie } })).status, 200)
    assert.throws(() =>
      s.save('u', {
        ...payload,
        prompt: {
          type: 'doc',
          content: [
            { type: 'image', attrs: { src: '/api/uploads/00000000-0000-0000-0000-000000000000' } }
          ]
        }
      })
    )
    assert.deepEqual(db.pragma('foreign_key_check'), [])
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
