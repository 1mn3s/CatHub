import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { object } from '../curriculum/validation.js'
import * as exercises from '../exercises/service.js'
const fail = (s: string): never => {
  throw new AppError(s, 400)
}
const now = () => new Date().toISOString()
export function settings(user: string) {
  const r = db.prepare('SELECT * FROM review_settings WHERE user_id=?').get(user) as any
  return r
    ? { intervals: JSON.parse(r.intervals_json), timezone: r.timezone }
    : { intervals: [1, 7, 30, 90], timezone: 'America/Sao_Paulo' }
}
export function configure(user: string, input: unknown) {
  const d = object(input)
  if (
    !Array.isArray(d.intervals) ||
    !d.intervals.length ||
    d.intervals.length > 12 ||
    d.intervals.some(
      (n, i) =>
        !Number.isInteger(n) ||
        n < 1 ||
        n > 3650 ||
        (i > 0 && n <= (d.intervals as number[])[i - 1])
    )
  )
    fail('Intervalos devem ser dias inteiros crescentes')
  try {
    new Intl.DateTimeFormat('en', { timeZone: String(d.timezone) }).format()
  } catch {
    fail('Fuso inválido')
  }
  db.prepare(
    'INSERT INTO review_settings VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET intervals_json=excluded.intervals_json,timezone=excluded.timezone'
  ).run(user, JSON.stringify(d.intervals), d.timezone)
  return settings(user)
}
export function day(user: string, date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: settings(user).timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date)
}
export function plus(date: string, days: number) {
  const value = new Date(date + 'T12:00:00Z')
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}
function topic(user: string, id: string) {
  if (
    !db
      .prepare("SELECT 1 FROM curriculum_items WHERE id=? AND user_id=? AND kind='topic'")
      .get(id, user)
  )
    throw new AppError('Tópico não encontrado', 404)
}
export function schedule(user: string, id: string) {
  topic(user, id)
  const today = day(user)
  db.prepare('INSERT OR IGNORE INTO review_plans VALUES(?,?,?,?,0,?)').run(
    randomUUID(),
    user,
    id,
    today,
    plus(today, settings(user).intervals[0])
  )
  return db.prepare('SELECT * FROM review_plans WHERE user_id=? AND topic_id=?').get(user, id)
}
function runRow(user: string, id: string) {
  const r = db
    .prepare('SELECT * FROM assessment_runs WHERE id=? AND user_id=?')
    .get(id, user) as any
  if (!r) throw new AppError('Tentativa não encontrada', 404)
  return r
}
function items(id: string) {
  return db
    .prepare('SELECT * FROM assessment_items WHERE run_id=? ORDER BY position')
    .all(id) as any[]
}
export function templates(user: string) {
  return (
    db.prepare('SELECT * FROM assessments WHERE user_id=? ORDER BY rowid DESC').all(user) as any[]
  ).map((t) => ({ ...t, config: JSON.parse(t.config_json) }))
}
function descendants(user: string, context: string) {
  const rows = db
    .prepare('SELECT id,parent_id FROM curriculum_items WHERE user_id=?')
    .all(user) as any[]
  const ids = new Set([context])
  for (let i = 0; i < 6; i++) for (const r of rows) if (ids.has(r.parent_id)) ids.add(r.id)
  return ids
}
export function create(user: string, input: unknown) {
  const d = object(input)
  if (typeof d.title !== 'string' || !d.title.trim() || d.title.length > 160)
    fail('Título inválido')
  const context = db
    .prepare(
      "SELECT * FROM curriculum_items WHERE id=? AND user_id=? AND kind IN ('subject','course','module')"
    )
    .get(d.contextId, user) as any
  if (!context) fail('Escolha disciplina, curso ou módulo')
  if (!Number.isInteger(d.count) || Number(d.count) < 1 || Number(d.count) > 100)
    fail('Quantidade entre 1 e 100')
  if (
    d.minutes !== null &&
    (!Number.isInteger(d.minutes) || Number(d.minutes) < 1 || Number(d.minutes) > 1440)
  )
    fail('Limite de tempo inválido')
  const scope = descendants(user, context.id)
  let pool = exercises
    .list(user)
    .filter((q) => !q.archived && q.context_id && scope.has(q.context_id))
  const f = object(d.filters || {})
  if (f.difficulty) pool = pool.filter((q) => q.difficulty === f.difficulty)
  if (f.type) pool = pool.filter((q) => q.type === f.type)
  if (f.tag) pool = pool.filter((q) => q.tags.includes(String(f.tag)))
  if (f.topicId) pool = pool.filter((q) => q.topicIds.includes(String(f.topicId)))
  if (d.questionIds !== undefined) {
    if (!Array.isArray(d.questionIds) || new Set(d.questionIds).size !== d.questionIds.length)
      fail('Seleção inválida')
    const ids = d.questionIds as string[]
    pool = ids.map(
      (id) => pool.find((q) => q.id === id) || fail('Questão fora do escopo ou filtro')
    )
  }
  if (pool.length < Number(d.count)) fail('Questões insuficientes')
  const ids = pool.slice(0, Number(d.count)).map((q) => q.id),
    id = randomUUID()
  db.prepare('INSERT INTO assessments VALUES(?,?,?,?,?,?)').run(
    id,
    user,
    context.id,
    String(d.title).trim(),
    JSON.stringify({ questionIds: ids, minutes: d.minutes, count: d.count }),
    now()
  )
  return { id }
}
export function start(user: string, id: string) {
  return db
    .transaction(() => {
      const t = templates(user).find((t) => t.id === id)
      if (!t) throw new AppError('Avaliação não encontrada', 404)
      const rid = randomUUID(),
        date = now()
      const snapshots = t.config.questionIds.map((id: string) => {
        const q = exercises.question(user, id)
        if (q.archived) fail('Há questão arquivada; crie outra avaliação')
        return q
      })
      db.prepare('INSERT INTO assessment_runs VALUES(?,?,?,?,?,NULL)').run(
        rid,
        user,
        id,
        date,
        t.config.minutes ? new Date(Date.now() + t.config.minutes * 60000).toISOString() : null
      )
      snapshots.forEach((q: any, i: number) =>
        db
          .prepare('INSERT INTO assessment_items VALUES(?,?,?,?,NULL,NULL)')
          .run(randomUUID(), rid, i, JSON.stringify(q))
      )
      return getRun(user, rid)
    })
    .immediate()
}
export function finish(user: string, id: string) {
  return db
    .transaction(() => {
      const run = runRow(user, id)
      if (!run.finished_at) {
        for (const i of items(id)) {
          const q = JSON.parse(i.snapshot_json),
            a = i.answer_json ? JSON.parse(i.answer_json) : null
          const score = ['choice', 'boolean'].includes(q.type)
            ? a?.selection === q.correctIndex
              ? 1
              : 0
            : a
              ? null
              : 0
          db.prepare('UPDATE assessment_items SET score=? WHERE id=?').run(score, i.id)
        }
        db.prepare('UPDATE assessment_runs SET finished_at=? WHERE id=?').run(now(), id)
        evidence(user, id)
      }
      return getRun(user, id, false)
    })
    .immediate()
}
export function getRun(user: string, id: string, expire = true): any {
  let run = runRow(user, id)
  if (expire && !run.finished_at && run.deadline && Date.now() >= Date.parse(run.deadline))
    return finish(user, id)
  const rawItems = items(id)
  const gradesByItem = new Map<string, any[]>()
  if (run.finished_at && rawItems.length) {
    const placeholders = rawItems.map(() => '?').join(',')
    const allGrades = db
      .prepare(
        `SELECT * FROM assessment_grades WHERE item_id IN (${placeholders}) ORDER BY rowid DESC`
      )
      .all(...rawItems.map((i) => i.id)) as any[]
    for (const g of allGrades) {
      let arr = gradesByItem.get(g.item_id)
      if (!arr) {
        arr = []
        gradesByItem.set(g.item_id, arr)
      }
      arr.push(g)
    }
  }
  const data = rawItems.map((i) => {
    let q = JSON.parse(i.snapshot_json)
    if (!run.finished_at) {
      const { expected, solution, correctIndex, ...safe } = q
      q = safe
    }
    return {
      id: i.id,
      position: i.position,
      question: q,
      answer: i.answer_json ? JSON.parse(i.answer_json) : null,
      score: run.finished_at ? i.score : null,
      grades: run.finished_at ? gradesByItem.get(i.id) || [] : []
    }
  })
  const pending = data.filter((i) => i.score === null).length,
    scored = data.reduce((s, i) => s + (i.score ?? 0), 0)
  return {
    ...run,
    items: data,
    summary: run.finished_at
      ? {
          total: data.length,
          pending,
          percent: (100 * scored) / data.length,
          final: pending === 0,
          passed: pending === 0 && (100 * scored) / data.length >= 80,
          topics: topicStats(rawItems)
        }
      : null
  }
}
export function answer(user: string, id: string, itemId: string, input: unknown) {
  return db
    .transaction(() => {
      const r = runRow(user, id)
      if (r.finished_at) fail('Tentativa encerrada')
      if (r.deadline && Date.now() >= Date.parse(r.deadline)) {
        return { expired: true }
      }
      const i = items(id).find((i) => i.id === itemId)
      if (!i) throw new AppError('Item não encontrado', 404)
      const d = object(input),
        q = JSON.parse(i.snapshot_json)
      if (
        ['choice', 'boolean'].includes(q.type) &&
        (!Number.isInteger(d.selection) ||
          Number(d.selection) < 0 ||
          Number(d.selection) >= q.options.length)
      )
        fail('Alternativa inválida')
      const content = exercises.rich(user, d.content)
      db.prepare('UPDATE assessment_items SET answer_json=? WHERE id=?').run(
        JSON.stringify({ content, selection: d.selection ?? null }),
        itemId
      )
      return { ok: true }
    })
    .immediate()
}
export function grade(user: string, id: string, itemId: string, input: unknown) {
  return db
    .transaction(() => {
      const r = runRow(user, id)
      if (!r.finished_at) fail('Encerre a tentativa antes de avaliar')
      const i = items(id).find((i) => i.id === itemId)
      if (!i) throw new AppError('Item não encontrado', 404)
      if (['choice', 'boolean'].includes(JSON.parse(i.snapshot_json).type))
        fail('Questão objetiva usa correção automática')
      const d = object(input)
      if (
        typeof d.score !== 'number' ||
        !Number.isFinite(d.score) ||
        d.score < 0 ||
        d.score > 1 ||
        typeof d.feedback !== 'string' ||
        d.feedback.length > 10000
      )
        fail('Nota deve ficar entre 0 e 1')
      db.prepare('INSERT INTO assessment_grades VALUES(?,?,?,?,?)').run(
        randomUUID(),
        itemId,
        d.score,
        d.feedback,
        now()
      )
      db.prepare('UPDATE assessment_items SET score=? WHERE id=?').run(d.score, itemId)
      evidence(user, id)
      return getRun(user, id)
    })
    .immediate()
}
export function topicStats(data: any[]) {
  const stats = new Map<string, { total: number; correct: number; pending: number }>()
  for (const i of data)
    for (const topicId of JSON.parse(i.snapshot_json).topicIds) {
      const v = stats.get(topicId) || { total: 0, correct: 0, pending: 0 }
      v.total++
      v.correct += i.score ?? 0
      if (i.score === null) v.pending++
      stats.set(topicId, v)
    }
  return [...stats].map(([topicId, v]) => ({
    topicId,
    ...v,
    percent: (100 * v.correct) / v.total,
    errorPercent: (100 * (v.total - v.pending - v.correct)) / v.total
  }))
}
function evidence(user: string, id: string) {
  const r = runRow(user, id)
  const runItems = items(id)
  if (!r.finished_at || runItems.some((i) => i.score === null)) return
  const stats = topicStats(runItems)
  if (!stats.length) return
  const allCompleted = (
    db
      .prepare(
        'SELECT i.score,i.snapshot_json,r.id AS evidence_run FROM assessment_items i JOIN assessment_runs r ON r.id=i.run_id WHERE r.user_id=? AND r.finished_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM assessment_items p WHERE p.run_id=r.id AND p.score IS NULL)'
      )
      .all(user) as Array<{ score: number; snapshot_json: string; evidence_run: string }>
  ).map((row) => ({
    score: row.score,
    evidence_run: row.evidence_run,
    snapshot: JSON.parse(row.snapshot_json) as { id: string; topicIds: string[] }
  }))
  const checkTopic = db.prepare(
    "SELECT 1 FROM curriculum_items WHERE id=? AND user_id=? AND kind='topic'"
  )
  const checkOverride = db.prepare(
    'SELECT 1 FROM topic_overrides WHERE topic_id=? AND user_id=?'
  )
  const updateTopic = db.prepare(
    'UPDATE curriculum_topics SET status=? WHERE item_id=? AND user_id=?'
  )
  for (const t of stats) {
    if (!checkTopic.get(t.topicId, user)) continue
    schedule(user, t.topicId)
    const relevant = allCompleted.filter((i) => i.snapshot.topicIds.includes(t.topicId))
    const count = relevant.length,
      runs = new Set(relevant.map((i) => i.evidence_run)).size,
      percent = (relevant.reduce((s, i) => s + i.score, 0) / count) * 100
    const status =
      count >= 3 &&
      new Set(relevant.map((i) => i.snapshot.id)).size >= 3 &&
      runs >= 2 &&
      percent >= 80
        ? 'mastered'
        : 'review'
    if (!checkOverride.get(t.topicId, user)) updateTopic.run(status, t.topicId, user)
  }
}
export function completeReview(user: string, id: string, input: unknown) {
  return db
    .transaction(() => {
      const p = db
        .prepare('SELECT * FROM review_plans WHERE id=? AND user_id=?')
        .get(id, user) as any
      if (!p) throw new AppError('Revisão não encontrada', 404)
      const d = object(input)
      if (
        typeof d.eventId !== 'string' ||
        !/^[-a-zA-Z0-9]{8,100}$/.test(d.eventId) ||
        typeof d.result !== 'number' ||
        !Number.isFinite(d.result) ||
        d.result < 0 ||
        d.result > 100
      )
        fail('Resultado ou identificador inválido')
      const existing = db.prepare('SELECT * FROM review_events WHERE id=?').get(d.eventId) as any
      if (existing) {
        if (existing.user_id !== user || existing.plan_id !== id || existing.result !== d.result)
          fail('Identificador já utilizado')
        return existing
      }
      const today = day(user)
      if (!p.due || p.due > today) fail('Revisão ainda não está prevista')
      const intervals = settings(user).intervals
      const stage = Number(d.result) >= 80 ? p.stage + 1 : 0,
        anchor = Number(d.result) >= 80 ? p.anchor : today
      const target = stage < intervals.length ? plus(anchor, intervals[stage]) : null
      const next = target && target <= today ? plus(today, 1) : target
      db.prepare('INSERT INTO review_events VALUES(?,?,?,?,?,?,?)').run(
        d.eventId,
        user,
        id,
        p.due,
        now(),
        d.result,
        next
      )
      db.prepare('UPDATE review_plans SET stage=?,anchor=?,due=? WHERE id=?').run(
        stage,
        anchor,
        next,
        id
      )
      if (
        Number(d.result) < 80 &&
        !db
          .prepare('SELECT 1 FROM topic_overrides WHERE topic_id=? AND user_id=?')
          .get(p.topic_id, user)
      )
        db.prepare(
          "UPDATE curriculum_topics SET status='review' WHERE item_id=? AND user_id=?"
        ).run(p.topic_id, user)
      return db.prepare('SELECT * FROM review_events WHERE id=?').get(d.eventId)
    })
    .immediate()
}
export function override(user: string, id: string, input: unknown) {
  topic(user, id)
  const d = object(input)
  if (!['diagnose', 'studying', 'mastered', 'review', 'paused'].includes(String(d.status)))
    fail('Status inválido')
  db.transaction(() => {
    db.prepare(
      'INSERT INTO topic_overrides VALUES(?,?,?,?) ON CONFLICT(topic_id) DO UPDATE SET status=excluded.status,created_at=excluded.created_at'
    ).run(id, user, d.status, now())
    db.prepare('UPDATE curriculum_topics SET status=? WHERE item_id=? AND user_id=?').run(
      d.status,
      id,
      user
    )
  })()
  return { ok: true }
}
export function dashboard(user: string) {
  const today = day(user),
    plans = db
      .prepare(
        `SELECT p.*,COALESCE(c.title,'Tópico removido') AS title FROM review_plans p LEFT JOIN curriculum_items c ON c.id=p.topic_id WHERE p.user_id=? ORDER BY p.due`
      )
      .all(user) as any[],
    runs = db
      .prepare(
        'SELECT r.*,a.title,a.context_id FROM assessment_runs r JOIN assessments a ON a.id=r.assessment_id WHERE r.user_id=? ORDER BY r.started_at DESC'
      )
      .all(user) as any[]
  const history = runs.map((r) => ({
    ...r,
    summary: getRun(user, r.id).summary
  }))
  const weak = new Map<string, any>()
  for (const r of history.filter((r) => r.summary?.final))
    for (const t of r.summary.topics) {
      const v = weak.get(t.topicId) || {
        topicId: t.topicId,
        total: 0,
        correct: 0
      }
      v.total += t.total
      v.correct += t.correct
      weak.set(t.topicId, v)
    }
  const weakPoints = [...weak.values()]
    .map((v) => ({ ...v, percent: (100 * v.correct) / v.total }))
    .filter((v) => v.percent < 80)
    .sort((a, b) => a.percent - b.percent)
  const nodesById = new Map(
    (
      db
        .prepare('SELECT id,parent_id,kind,title FROM curriculum_items WHERE user_id=?')
        .all(user) as Array<{ id: string; parent_id: string | null; kind: string; title: string }>
    ).map((n) => [n.id, n])
  )
  const evolution = new Map<string, any>()
  for (const r of history) {
    let c: string | null = r.context_id,
      subject: { id: string; title: string } | null = null
    for (let depth = 0; c && depth < 6; depth++) {
      const node = nodesById.get(c)
      if (!node) break
      if (node.kind === 'subject') {
        subject = node
        break
      }
      c = node.parent_id
    }
    const key = subject?.id || 'removed'
    const row = evolution.get(key) || {
      subjectId: key,
      title: subject?.title || 'Sem disciplina atual',
      points: []
    }
    row.points.push({
      runId: r.id,
      date: r.started_at,
      percent: r.summary?.percent ?? null,
      pending: r.summary?.pending ?? null
    })
    evolution.set(key, row)
  }
  return {
    evolution: [...evolution.values()],
    today,
    settings: settings(user),
    overdue: plans.filter((p) => p.due && p.due < today),
    todayReviews: plans.filter((p) => p.due === today),
    upcoming: plans.filter((p) => p.due && p.due > today),
    completed: plans.filter((p) => !p.due),
    events: db
      .prepare('SELECT * FROM review_events WHERE user_id=? ORDER BY performed DESC')
      .all(user),
    history,
    weakPoints
  }
}
