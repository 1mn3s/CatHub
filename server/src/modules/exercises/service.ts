import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { normalizeDoc } from '../../content.js'
import { object } from '../curriculum/validation.js'
export const types = ['choice', 'boolean', 'short', 'essay', 'code', 'math', 'image']
const fail = (message: string): never => {
  throw new AppError(message, 400)
}
const text = (v: unknown, max = 10000) =>
  typeof v === 'string' && v.length <= max ? v : fail('Texto inválido')
export function rich(user: string, value: unknown) {
  let doc
  try {
    doc = normalizeDoc(value)
  } catch {
    return fail('Documento inválido')
  }
  const visit = (n: typeof doc) => {
    if (n.type === 'image') {
      const id = String(n.attrs?.src || '')
        .split('/')
        .at(-1)
      if (!db.prepare('SELECT 1 FROM uploads WHERE id=? AND user_id=?').get(id, user))
        fail('Imagem não pertence à conta')
    }
    n.content?.forEach(visit)
  }
  visit(doc)
  return doc
}
export function validate(user: string, input: unknown) {
  const d = object(input)
  if (!types.includes(String(d.type))) fail('Tipo inválido')
  const title = text(d.title, 160).trim()
  if (!title) fail('Título obrigatório')
  const options =
    d.type === 'choice' ? d.options : d.type === 'boolean' ? ['Verdadeiro', 'Falso'] : []
  if (
    !Array.isArray(options) ||
    options.length > 10 ||
    (d.type === 'choice' && options.length < 2) ||
    options.some((v) => typeof v !== 'string' || !v.trim() || v.length > 1000)
  )
    fail('Alternativas inválidas')
  const correctIndex = ['choice', 'boolean'].includes(String(d.type)) ? d.correctIndex : null
  if (
    correctIndex !== null &&
    (!Number.isInteger(correctIndex) ||
      Number(correctIndex) < 0 ||
      Number(correctIndex) >= (options as unknown[]).length)
  )
    fail('Gabarito inválido')
  if (!['beginner', 'intermediate', 'advanced'].includes(String(d.difficulty)))
    fail('Dificuldade inválida')
  if (
    !Array.isArray(d.tags) ||
    d.tags.length > 16 ||
    d.tags.some((v) => typeof v !== 'string' || v.length > 40)
  )
    fail('Tags inválidas')
  const topicIds = d.topicIds ?? []
  if (!Array.isArray(topicIds) || topicIds.length > 100) fail('Tópicos inválidos')
  for (const id of topicIds as unknown[])
    if (
      typeof id !== 'string' ||
      !db
        .prepare("SELECT 1 FROM curriculum_items WHERE id=? AND user_id=? AND kind='topic'")
        .get(id, user)
    )
      fail('Tópico inválido')
  return {
    title,
    type: d.type as string,
    prompt: rich(user, d.prompt),
    options: options as string[],
    correctIndex: correctIndex as number | null,
    expected: rich(user, d.expected),
    solution: rich(user, d.solution),
    difficulty: d.difficulty as string,
    tags: d.tags as string[],
    source: text(d.source, 2000),
    topicIds: topicIds as string[]
  }
}
export type Question = ReturnType<typeof validate>
export function owned(user: string, id: string) {
  const row = db.prepare('SELECT * FROM exercises WHERE id=? AND user_id=?').get(id, user) as
    | { id: string; context_id: string | null; archived: number }
    | undefined
  if (!row) throw new AppError('Questão não encontrada', 404)
  return row
}
function revision(id: string) {
  return db
    .prepare('SELECT * FROM exercise_revisions WHERE exercise_id=? ORDER BY rowid DESC LIMIT 1')
    .get(id) as { id: string; data_json: string }
}
export function question(user: string, id: string) {
  const row = owned(user, id),
    rev = revision(id)
  return { ...row, ...(JSON.parse(rev.data_json) as Question), revisionId: rev.id }
}
export function list(user: string, context?: string) {
  const sql = `
    WITH latest AS (
      SELECT exercise_id, id AS rev_id, data_json,
             ROW_NUMBER() OVER (PARTITION BY exercise_id ORDER BY rowid DESC) AS rn
      FROM exercise_revisions
    )
    SELECT e.id, e.user_id, e.context_id, e.archived, e.created_at, l.rev_id, l.data_json
    FROM exercises e
    JOIN latest l ON l.exercise_id = e.id AND l.rn = 1
    WHERE e.user_id = ? ${context ? 'AND e.context_id = ?' : ''}
    ORDER BY e.rowid DESC`
  const rows = (context ? db.prepare(sql).all(user, context) : db.prepare(sql).all(user)) as Array<{
    id: string
    user_id: string
    context_id: string | null
    archived: number
    created_at: string
    rev_id: string
    data_json: string
  }>
  return rows.map(({ rev_id, data_json, ...row }) => ({
    ...row,
    ...(JSON.parse(data_json) as Question),
    revisionId: rev_id
  }))
}
export function save(user: string, input: unknown, id?: string) {
  const d = object(input),
    values = validate(user, d)
  return db
    .transaction(() => {
      const context = d.contextId
      if (
        context !== null &&
        (typeof context !== 'string' ||
          !db
            .prepare(
              "SELECT 1 FROM curriculum_items WHERE id=? AND user_id=? AND kind IN ('subject','course','lesson')"
            )
            .get(context, user))
      )
        fail('Selecione disciplina, curso ou aula própria')
      const date = new Date().toISOString()
      if (id) {
        owned(user, id)
        db.prepare('UPDATE exercises SET context_id=? WHERE id=?').run(context, id)
      } else {
        id = randomUUID()
        db.prepare('INSERT INTO exercises VALUES(?,?,?,0,?)').run(id, user, context, date)
      }
      db.prepare('INSERT INTO exercise_revisions VALUES(?,?,?,?)').run(
        randomUUID(),
        id,
        JSON.stringify(values),
        date
      )
      return question(user, id!)
    })
    .immediate()
}
export function attempts(user: string, id: string) {
  owned(user, id)
  const rows = db
    .prepare(
      `SELECT a.*, r.data_json AS rev_data_json
       FROM exercise_attempts a
       JOIN exercise_revisions r ON r.id = a.revision_id
       WHERE a.exercise_id = ? AND a.user_id = ?
       ORDER BY a.rowid DESC`
    )
    .all(id, user) as any[]
  if (!rows.length) return []
  const placeholders = rows.map(() => '?').join(',')
  const allCorrections = db
    .prepare(
      `SELECT * FROM exercise_corrections WHERE attempt_id IN (${placeholders}) ORDER BY rowid DESC`
    )
    .all(...rows.map((r) => r.id)) as any[]
  const corrMap = new Map<string, any[]>()
  for (const c of allCorrections) {
    let arr = corrMap.get(c.attempt_id)
    if (!arr) {
      arr = []
      corrMap.set(c.attempt_id, arr)
    }
    arr.push({ ...c, ...JSON.parse(c.data_json) })
  }
  return rows.map(({ rev_data_json, ...a }) => ({
    ...a,
    answer: JSON.parse(a.answer_json),
    question: JSON.parse(rev_data_json),
    corrections: corrMap.get(a.id) || []
  }))
}
export function attempt(user: string, id: string, input: unknown) {
  const d = object(input)
  return db
    .transaction(() => {
      const q = question(user, id)
      if (q.archived) fail('Questão arquivada')
      if (!Number.isInteger(d.seconds) || Number(d.seconds) < 0 || Number(d.seconds) > 31536000)
        fail('Tempo inválido')
      const answer = rich(user, d.answer),
        selection = d.selection ?? null
      if (
        ['choice', 'boolean'].includes(q.type) &&
        (!Number.isInteger(selection) ||
          Number(selection) < 0 ||
          Number(selection) >= q.options.length)
      )
        fail('Selecione uma alternativa')
      const result = ['choice', 'boolean'].includes(q.type)
        ? selection === q.correctIndex
          ? 'correct'
          : 'incorrect'
        : 'manual'
      const aid = randomUUID()
      db.prepare('INSERT INTO exercise_attempts VALUES(?,?,?,?,?,?,?,?)').run(
        aid,
        user,
        id,
        q.revisionId,
        JSON.stringify({ content: answer, selection }),
        d.seconds,
        result,
        new Date().toISOString()
      )
      return attempts(user, id).find((a) => a.id === aid)
    })
    .immediate()
}
export function correct(user: string, id: string, input: unknown, date = new Date().toISOString()) {
  const a = db.prepare('SELECT * FROM exercise_attempts WHERE id=? AND user_id=?').get(id, user) as
    | { id: string }
    | undefined
  if (!a) throw new AppError('Tentativa não encontrada', 404)
  const d = object(input)
  if (
    !['corrected', 'review', 'mastered'].includes(String(d.status)) ||
    !['correct', 'incorrect', 'partial'].includes(String(d.assessment))
  )
    fail('Avaliação inválida')
  const data = {
    assessment: d.assessment,
    detail: rich(user, d.detail),
    where: text(d.where),
    why: text(d.why),
    how: rich(user, d.how)
  }
  db.prepare('INSERT INTO exercise_corrections VALUES(?,?,?,?,?)').run(
    randomUUID(),
    id,
    JSON.stringify(data),
    d.status,
    date
  )
  return { ok: true }
}
export function errors(user: string) {
  const rows = db
    .prepare(
      `WITH latest_rev AS (
         SELECT exercise_id, data_json,
                ROW_NUMBER() OVER (PARTITION BY exercise_id ORDER BY rowid DESC) AS rn
         FROM exercise_revisions
       )
       SELECT a.*, r.data_json AS rev_data_json, lr.data_json AS latest_data_json
       FROM exercise_attempts a
       JOIN exercises e ON e.id = a.exercise_id
       JOIN exercise_revisions r ON r.id = a.revision_id
       JOIN latest_rev lr ON lr.exercise_id = e.id AND lr.rn = 1
       WHERE a.user_id = ?
       ORDER BY e.rowid DESC, a.rowid DESC`
    )
    .all(user) as any[]
  if (!rows.length) return []
  const corrRows = db
    .prepare(
      `SELECT c.* FROM exercise_corrections c
       JOIN exercise_attempts a ON a.id = c.attempt_id
       WHERE a.user_id = ?
       ORDER BY c.rowid DESC`
    )
    .all(user) as any[]
  const corrMap = new Map<string, any[]>()
  for (const c of corrRows) {
    let arr = corrMap.get(c.attempt_id)
    if (!arr) {
      arr = []
      corrMap.set(c.attempt_id, arr)
    }
    arr.push({ ...c, ...JSON.parse(c.data_json) })
  }
  const result: any[] = []
  for (const { rev_data_json, latest_data_json, ...a } of rows) {
    const corrections = corrMap.get(a.id) || []
    if (
      a.result === 'incorrect' ||
      corrections[0]?.assessment === 'incorrect' ||
      corrections[0]?.status === 'review'
    ) {
      result.push({
        ...a,
        answer: JSON.parse(a.answer_json),
        question: JSON.parse(rev_data_json),
        corrections,
        exerciseTitle: (JSON.parse(latest_data_json) as Question).title
      })
    }
  }
  return result
}
export function archive(user: string, id: string) {
  owned(user, id)
  db.prepare('UPDATE exercises SET archived=1 WHERE id=?').run(id)
  return { ok: true }
}

export function exportExercises(user: string) {
  return list(user).map((q) => ({
    id: q.id,
    contextId: q.context_id,
    archived: q.archived,
    revisions: db
      .prepare('SELECT * FROM exercise_revisions WHERE exercise_id=? ORDER BY rowid')
      .all(q.id),
    attempts: attempts(user, q.id)
  }))
}
export function importExercises(
  user: string,
  input: unknown,
  contexts: Map<string, string>,
  uploads: Map<string, string>
) {
  if (!Array.isArray(input) || input.length > 5000) fail('Exercícios inválidos no backup')
  const exerciseIds = new Map<string, string>()
  const rewrite = (value: unknown): any => {
    if (Array.isArray(value)) return value.map(rewrite)
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [
          k,
          k === 'src' && typeof v === 'string' && uploads.has(v.split('/').at(-1)!)
            ? '/api/uploads/' + uploads.get(v.split('/').at(-1)!)
            : rewrite(v)
        ])
      )
    return value
  }
  for (const raw of input as any[]) {
    const e = object(raw),
      eid = randomUUID(),
      revisionIds = new Map<string, string>()
    if (
      !Array.isArray(e.revisions) ||
      !e.revisions.length ||
      e.revisions.length > 10000 ||
      !Array.isArray(e.attempts) ||
      e.attempts.length > 10000
    )
      fail('Histórico inválido')
    if (typeof e.id !== 'string' || exerciseIds.has(e.id)) fail('ID de exercício inválido')
    exerciseIds.set(String(e.id), eid)
    const context = e.contextId === null ? null : contexts.get(String(e.contextId))
    if (context === undefined) fail('Contexto ausente no backup')
    db.prepare('INSERT INTO exercises VALUES(?,?,?,?,?)').run(
      eid,
      user,
      context,
      e.archived === 1 ? 1 : 0,
      new Date().toISOString()
    )
    for (const rev of e.revisions as any[]) {
      if (typeof rev.id !== 'string' || revisionIds.has(rev.id)) fail('Revisão inválida')
      const data = rewrite(JSON.parse(text(rev.data_json, 3000000)))
      data.topicIds = (data.topicIds || []).map((id: string) => contexts.get(id)).filter(Boolean)
      const safe = validate(user, data),
        rid = randomUUID()
      revisionIds.set(rev.id, rid)
      db.prepare('INSERT INTO exercise_revisions VALUES(?,?,?,?)').run(
        rid,
        eid,
        JSON.stringify(safe),
        text(rev.created_at, 100)
      )
    }
    for (const a of e.attempts as any[]) {
      const rid = revisionIds.get(a.revision_id)
      if (!rid || !Number.isInteger(a.seconds) || a.seconds < 0 || a.seconds > 31536000)
        fail('Tentativa inválida')
      const snap = JSON.parse(
          (db.prepare('SELECT data_json FROM exercise_revisions WHERE id=?').get(rid) as any)
            .data_json
        ),
        answer = rewrite(a.answer),
        doc = rich(user, answer.content),
        selection = answer.selection
      if (
        ['choice', 'boolean'].includes(snap.type) &&
        (!Number.isInteger(selection) || selection < 0 || selection >= snap.options.length)
      )
        fail('Alternativa inválida')
      const result = ['choice', 'boolean'].includes(snap.type)
          ? selection === snap.correctIndex
            ? 'correct'
            : 'incorrect'
          : 'manual',
        aid = randomUUID()
      db.prepare('INSERT INTO exercise_attempts VALUES(?,?,?,?,?,?,?,?)').run(
        aid,
        user,
        eid,
        rid,
        JSON.stringify({ content: doc, selection }),
        a.seconds,
        result,
        text(a.created_at, 100)
      )
      if (!Array.isArray(a.corrections) || a.corrections.length > 10000) fail('Correções inválidas')
      for (const c of [...a.corrections].reverse())
        correct(user, aid, rewrite(c), text(c.created_at, 100))
    }
  }
  return exerciseIds
}
