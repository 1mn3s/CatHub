import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { object } from '../curriculum/validation.js'
import { validate, rich } from '../exercises/service.js'
import { configure, settings } from './service.js'
export function exportLearning(user: string) {
  const assessments = db
    .prepare('SELECT * FROM assessments WHERE user_id=? ORDER BY rowid')
    .all(user)
  const runs = db.prepare('SELECT * FROM assessment_runs WHERE user_id=? ORDER BY rowid').all(user)
  return {
    assessments,
    runs,
    items: db
      .prepare(
        'SELECT i.* FROM assessment_items i JOIN assessment_runs r ON r.id=i.run_id WHERE r.user_id=? ORDER BY i.rowid'
      )
      .all(user),
    grades: db
      .prepare(
        'SELECT g.* FROM assessment_grades g JOIN assessment_items i ON i.id=g.item_id JOIN assessment_runs r ON r.id=i.run_id WHERE r.user_id=? ORDER BY g.rowid'
      )
      .all(user),
    plans: db.prepare('SELECT * FROM review_plans WHERE user_id=? ORDER BY rowid').all(user),
    events: db.prepare('SELECT * FROM review_events WHERE user_id=? ORDER BY rowid').all(user),
    overrides: db.prepare('SELECT * FROM topic_overrides WHERE user_id=?').all(user),
    settings: settings(user)
  }
}
export function importLearning(
  user: string,
  input: unknown,
  contexts: Map<string, string>,
  exercises: Map<string, string>,
  uploads: Map<string, string>
) {
  if (input === undefined) return
  const d = object(input),
    fail = (): never => {
      throw new AppError('Avaliações ou revisões inválidas no backup', 400)
    }
  const rows = (key: string): any[] => {
    const value = d[key]
    if (!Array.isArray(value) || value.length > 100000) return fail()
    return value
  }
  const maps = new Map<string, Map<string, string>>()
  for (const key of ['assessments', 'runs', 'items', 'grades', 'plans', 'events']) {
    const map = new Map<string, string>()
    for (const row of rows(key)) {
      if (!row || typeof row.id !== 'string' || map.has(row.id)) fail()
      map.set(row.id, randomUUID())
    }
    maps.set(key, map)
  }
  const id = (key: string, old: string) => maps.get(key)?.get(old) || fail()
  const context = (old: string | null) => (old === null ? null : contexts.get(old) || fail())
  const date = (v: unknown): string =>
    typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : fail()
  const nullable = (v: unknown) => (v === null ? null : date(v))
  const rewrite = (value: any): any =>
    Array.isArray(value)
      ? value.map(rewrite)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value).map(([k, v]) => [
              k,
              k === 'src' && typeof v === 'string' && uploads.has(v.split('/').at(-1)!)
                ? '/api/uploads/' + uploads.get(v.split('/').at(-1)!)
                : rewrite(v)
            ])
          )
        : value
  for (const a of rows('assessments')) {
    const config = JSON.parse(a.config_json)
    if (
      typeof a.title !== 'string' ||
      a.title.length > 160 ||
      !Array.isArray(config.questionIds) ||
      config.questionIds.length < 1 ||
      config.questionIds.length > 100
    )
      fail()
    config.questionIds = config.questionIds.map((q: string) => exercises.get(q) || fail())
    if (
      config.minutes !== null &&
      (!Number.isInteger(config.minutes) || config.minutes < 1 || config.minutes > 1440)
    )
      fail()
    db.prepare('INSERT INTO assessments VALUES(?,?,?,?,?,?)').run(
      id('assessments', a.id),
      user,
      context(a.context_id),
      a.title,
      JSON.stringify(config),
      date(a.created_at)
    )
  }
  for (const r of rows('runs'))
    db.prepare('INSERT INTO assessment_runs VALUES(?,?,?,?,?,?)').run(
      id('runs', r.id),
      user,
      id('assessments', r.assessment_id),
      date(r.started_at),
      nullable(r.deadline),
      nullable(r.finished_at)
    )
  for (const i of rows('items')) {
    const raw = rewrite(JSON.parse(i.snapshot_json))
    raw.topicIds = (raw.topicIds || []).map((t: string) => contexts.get(t)).filter(Boolean)
    const q = { ...validate(user, raw), id: exercises.get(raw.id) || raw.id }
    const a = i.answer_json ? rewrite(JSON.parse(i.answer_json)) : null
    if (a) {
      a.content = rich(user, a.content)
      if (
        ['choice', 'boolean'].includes(q.type) &&
        (!Number.isInteger(a.selection) || a.selection < 0 || a.selection >= q.options.length)
      )
        fail()
    }
    if (!Number.isInteger(i.position) || i.position < 0 || i.position > 99) fail()
    db.prepare('INSERT INTO assessment_items VALUES(?,?,?,?,?,?)').run(
      id('items', i.id),
      id('runs', i.run_id),
      i.position,
      JSON.stringify(q),
      a ? JSON.stringify(a) : null,
      i.score
    )
  }
  for (const g of rows('grades')) {
    if (typeof g.feedback !== 'string' || g.feedback.length > 10000) fail()
    db.prepare('INSERT INTO assessment_grades VALUES(?,?,?,?,?)').run(
      id('grades', g.id),
      id('items', g.item_id),
      g.score,
      g.feedback,
      date(g.created_at)
    )
  }
  for (const p of rows('plans')) {
    const topic = context(p.topic_id)
    if (
      (topic &&
        !db
          .prepare("SELECT 1 FROM curriculum_items WHERE id=? AND user_id=? AND kind='topic'")
          .get(topic, user)) ||
      !Number.isInteger(p.stage) ||
      p.stage < 0 ||
      p.stage > 12
    )
      fail()
    db.prepare('INSERT INTO review_plans VALUES(?,?,?,?,?,?)').run(
      id('plans', p.id),
      user,
      topic,
      date(p.anchor).slice(0, 10),
      p.stage,
      p.due === null ? null : date(p.due).slice(0, 10)
    )
  }
  for (const e of rows('events'))
    db.prepare('INSERT INTO review_events VALUES(?,?,?,?,?,?,?)').run(
      id('events', e.id),
      user,
      id('plans', e.plan_id),
      date(e.scheduled).slice(0, 10),
      date(e.performed),
      e.result,
      e.next_due === null ? null : date(e.next_due).slice(0, 10)
    )
  for (const o of rows('overrides')) {
    if (!['diagnose', 'studying', 'mastered', 'review', 'paused'].includes(o.status)) fail()
    const topic = context(o.topic_id)
    if (
      !db.prepare('SELECT 1 FROM curriculum_topics WHERE item_id=? AND user_id=?').get(topic, user)
    )
      fail()
    db.prepare('INSERT INTO topic_overrides VALUES(?,?,?,?)').run(
      topic,
      user,
      o.status,
      date(o.created_at)
    )
  }
  if (!db.prepare('SELECT 1 FROM review_settings WHERE user_id=?').get(user))
    configure(user, d.settings)
}
