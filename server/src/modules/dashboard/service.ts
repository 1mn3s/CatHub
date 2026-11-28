import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { object } from '../curriculum/validation.js'
import { settings, day, plus } from '../assessment/service.js'
import { localDay } from '../local-workspace/model.js'
const all = (sql: string, ...args: any[]) => db.prepare(sql).all(...args) as any[]
const one = (sql: string, ...args: any[]) => db.prepare(sql).get(...args) as any
const fail = (text: string): never => {
  throw new AppError(text, 400)
}
export function session(user: string, input: unknown) {
  const d = object(input)
  if (
    typeof d.studiedAt !== 'string' ||
    !Number.isFinite(Date.parse(d.studiedAt)) ||
    Date.parse(d.studiedAt) > Date.now() ||
    !Number.isInteger(d.minutes) ||
    Number(d.minutes) < 1 ||
    Number(d.minutes) > 1440 ||
    typeof d.note !== 'string' ||
    d.note.length > 1000
  )
    fail('Sessão inválida')
  if (
    d.contextId !== null &&
    (typeof d.contextId !== 'string' ||
      !one('SELECT 1 FROM curriculum_items WHERE id=? AND user_id=?', d.contextId, user))
  )
    fail('Contexto inválido')
  const id = randomUUID()
  db.prepare('INSERT INTO study_sessions VALUES(?,?,?,?,?,?)').run(
    id,
    user,
    d.contextId,
    new Date(String(d.studiedAt)).toISOString(),
    d.minutes,
    d.note
  )
  return { id }
}
export function goal(user: string, input: unknown) {
  const d = object(input)
  if (
    typeof d.month !== 'string' ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(d.month) ||
    !Number.isInteger(d.minutes) ||
    Number(d.minutes) < 0 ||
    Number(d.minutes) > 100000 ||
    !Number.isInteger(d.exercises) ||
    Number(d.exercises) < 0 ||
    Number(d.exercises) > 100000
  )
    fail('Meta inválida')
  db.prepare(
    'INSERT INTO monthly_goals VALUES(?,?,?,?) ON CONFLICT(user_id,month) DO UPDATE SET minutes=excluded.minutes,exercises=excluded.exercises'
  ).run(user, d.month, d.minutes, d.exercises)
  return { ok: true }
}
export function record(user: string, input: unknown) {
  const d = object(input)
  if (
    !['project', 'certification'].includes(String(d.kind)) ||
    !['planned', 'active', 'completed'].includes(String(d.status)) ||
    typeof d.title !== 'string' ||
    !d.title.trim() ||
    d.title.length > 160 ||
    typeof d.source !== 'string' ||
    d.source.length > 2000
  )
    fail('Registro inválido')
  const id = randomUUID()
  db.prepare('INSERT INTO learning_records VALUES(?,?,?,?,?,?,?)').run(
    id,
    user,
    d.kind,
    String(d.title).trim(),
    d.status,
    d.source,
    new Date().toISOString()
  )
  return { id }
}
const ancestry = `WITH RECURSIVE ancestry(node_id,ancestor_id) AS (
 SELECT id,id FROM curriculum_items WHERE user_id=@user
 UNION ALL SELECT a.node_id,c.parent_id FROM ancestry a JOIN curriculum_items c ON c.id=a.ancestor_id WHERE c.parent_id IS NOT NULL AND c.user_id=@user)`
export function stats(user: string, timezoneOverride?: string) {
  if (timezoneOverride) {
    try {
      if (timezoneOverride.length > 100) throw Error('timezone')
      new Intl.DateTimeFormat('en', { timeZone: timezoneOverride }).format()
    } catch {
      throw new AppError('Fuso horário inválido', 400)
    }
  }
  return db
    .transaction(() => {
      const timezone = timezoneOverride || settings(user).timezone,
        today = timezoneOverride ? localDay(Date.now(), timezoneOverride) : day(user),
        month = today.slice(0, 7),
        from = plus(today, -29),
        start = new Date(today + 'T12:00:00Z'),
        weekday = (start.getUTCDay() + 6) % 7,
        monday = plus(today, -weekday)
      // Convert timestamps to the user's configured timezone in JS using a single
      // Intl.DateTimeFormat, allowing SQLite range scans on indexed timestamp columns.
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      })
      const toLocalDay = (value: string | null | undefined) => {
        if (!value) return null
        const ms = Date.parse(String(value))
        return Number.isNaN(ms) ? null : formatter.format(new Date(ms))
      }
      const counts = one(
        `SELECT SUM(kind='subject') subjects,SUM(kind='course') courses,SUM(kind='module') modules,SUM(kind='topic') topics,COALESCE(SUM(CASE WHEN kind='topic' THEN estimated_minutes ELSE 0 END),0)/60.0 plannedHours FROM curriculum_items WHERE user_id=?`,
        user
      )
      counts.plannedHours = one(
        ancestry +
          ` SELECT COALESCE(SUM(i.estimated_minutes),0)/60.0 hours FROM curriculum_items i WHERE i.user_id=@user AND i.estimated_minutes>0 AND NOT EXISTS(SELECT 1 FROM ancestry a JOIN curriculum_items child ON child.id=a.node_id WHERE a.ancestor_id=i.id AND a.node_id<>i.id AND child.estimated_minutes>0)`,
        { user }
      ).hours
      const topicCounts = one(
        `SELECT SUM(status='mastered') mastered,SUM(status='studying') studying,SUM(status IN ('diagnose','review','paused')) pending FROM curriculum_topics WHERE user_id=?`,
        user
      )
      const observations = one(
        `SELECT COUNT(*) answered,COUNT(score) graded,AVG(score)*100 accuracy,COUNT(DISTINCT CASE WHEN score=0 THEN question_key END) incorrectQuestions,COALESCE(SUM(score IS NULL),0) pendingCorrections FROM dashboard_observations WHERE user_id=?`,
        user
      )
      const time = one(
        'SELECT COALESCE(SUM(seconds),0)/3600.0 performedHours FROM dashboard_time WHERE user_id=?',
        user
      )
      const reviews = one(
        `SELECT COUNT(due) pending,SUM(due<?) overdue,SUM(due=?) today FROM review_plans WHERE user_id=?`,
        today,
        today,
        user
      )
      const areas = all(
        ancestry +
          ` SELECT c.id,c.title,COUNT(t.item_id) total,COALESCE(SUM(t.status='mastered'),0) mastered FROM curriculum_items c LEFT JOIN ancestry a ON a.ancestor_id=c.id LEFT JOIN curriculum_topics t ON t.item_id=a.node_id WHERE c.user_id=@user AND c.kind='area' GROUP BY c.id ORDER BY c.position`,
        { user }
      )
      const timeMinDay = plus(today, -55)
      const monthFirstDay = `${month}-01`
      const timeScanBound = `${plus(timeMinDay < monthFirstDay ? timeMinDay : monthFirstDay, -1)}T00:00:00.000Z`
      const timeRows = all(
        'SELECT recorded_at, seconds FROM dashboard_time WHERE user_id=? AND recorded_at>=?',
        user,
        timeScanBound
      )
      const dailyTimeMap = new Map<string, number>()
      let monthSeconds = 0
      for (const r of timeRows) {
        const d = toLocalDay(r.recorded_at)
        if (!d) continue
        if (d >= timeMinDay) dailyTimeMap.set(d, (dailyTimeMap.get(d) || 0) + (r.seconds || 0))
        if (d.slice(0, 7) === month) monthSeconds += r.seconds || 0
      }
      const dailyTime = [...dailyTimeMap.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, secs]) => ({ date, hours: secs / 3600.0 }))
      const monthHours = monthSeconds / 3600.0
      const weekly = Array.from({ length: 8 }, (_, i) => {
        const date = plus(monday, (i - 7) * 7)
        const endDate = plus(date, 6)
        return {
          date,
          hours: dailyTime
            .filter((r) => r.date >= date && r.date <= endDate)
            .reduce((s, r) => s + r.hours, 0)
        }
      })
      const obsScanBound = `${plus(from < monthFirstDay ? from : monthFirstDay, -1)}T00:00:00.000Z`
      const obsRows = all(
        'SELECT recorded_at, score FROM dashboard_observations WHERE user_id=? AND recorded_at>=?',
        user,
        obsScanBound
      )
      const accBuckets = new Map<string, { graded: number; sum: number }>()
      let monthExercises = 0
      let todayAnswered = 0
      for (const r of obsRows) {
        const d = toLocalDay(r.recorded_at)
        if (!d) continue
        if (d >= from) {
          let b = accBuckets.get(d)
          if (!b) {
            b = { graded: 0, sum: 0 }
            accBuckets.set(d, b)
          }
          if (r.score !== null && r.score !== undefined) {
            b.graded++
            b.sum += Number(r.score)
          }
        }
        if (d.slice(0, 7) === month) monthExercises++
        if (d === today) todayAnswered++
      }
      const accuracy = [...accBuckets.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, b]) => ({
          date,
          graded: b.graded,
          percent: b.graded ? (b.sum / b.graded) * 100 : null
        }))
      const distribution = all(
        ancestry +
          ` SELECT COALESCE(c.id,'unassigned') id,COALESCE(c.title,'Sem disciplina') title,SUM(t.seconds)/3600.0 hours FROM dashboard_time t LEFT JOIN ancestry a ON a.node_id=t.context_id AND a.ancestor_id IN (SELECT id FROM curriculum_items WHERE kind='subject' AND user_id=@user) LEFT JOIN curriculum_items c ON c.id=a.ancestor_id WHERE t.user_id=@user GROUP BY c.id ORDER BY hours DESC`,
        { user }
      )
      const activityBound = `${plus(from, -1)}T00:00:00.000Z`
      const activityRows = all(
        'SELECT recorded_at FROM dashboard_activity WHERE user_id=? AND recorded_at>=?',
        user,
        activityBound
      )
      const activityMap = new Map<string, any>()
      for (const r of activityRows) {
        const d = toLocalDay(r.recorded_at)
        if (d && d >= from) activityMap.set(d, (activityMap.get(d) || 0) + 1)
      }
      const activity = Array.from({ length: 30 }, (_, i) => ({
        date: plus(from, i),
        count: activityMap.get(plus(from, i)) || 0
      }))
      const agendas = all(
        `SELECT p.id,p.topic_id,p.due,c.title FROM review_plans p LEFT JOIN curriculum_items c ON c.id=p.topic_id WHERE p.user_id=? AND p.due BETWEEN ? AND ? ORDER BY p.due`,
        user,
        monday,
        plus(monday, 6)
      )
      const agenda = Array.from({ length: 7 }, (_, i) => {
        const date = plus(monday, i)
        return {
          date,
          reviews: agendas.filter((r) => r.due === date),
          hours: (dailyTimeMap.get(date) || 0) / 3600.0
        }
      })
      const target =
        one('SELECT * FROM monthly_goals WHERE user_id=? AND month=?', user, month) || null
      const completedAttempts = all(
        `SELECT a.id,a.exercise_id,a.created_at,a.seconds,a.result,e.context_id,json_extract(r.data_json,'$.title') title FROM exercise_attempts a JOIN exercises e ON e.id=a.exercise_id JOIN exercise_revisions r ON r.id=a.revision_id WHERE a.user_id=? AND (a.result<>'manual' OR EXISTS(SELECT 1 FROM exercise_corrections c WHERE c.attempt_id=a.id)) ORDER BY a.created_at DESC`,
        user
      )
      const exerciseDailyMap = new Map<string, number>()
      const completedExerciseIds = new Set<string>()
      const exerciseRecords = completedAttempts.map((r) => {
        const d = toLocalDay(r.created_at)
        completedExerciseIds.add(r.exercise_id)
        if (d) exerciseDailyMap.set(d, (exerciseDailyMap.get(d) || 0) + 1)
        return { ...r, date: d }
      })
      const exerciseDaily = [...exerciseDailyMap.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, count]) => ({ date, count }))
      const languageTitles = new Set(['Português', 'Inglês', 'Alemão', 'Japonês'])
      return {
        today,
        timezone,
        counts: {
          ...Object.fromEntries(
            Object.entries({ ...counts, ...topicCounts }).map(([k, v]) => [k, v ?? 0])
          ),
          ...observations,
          ...time,
          reviewsPending: reviews.pending || 0,
          reviewsOverdue: reviews.overdue || 0
        },
        areas,
        weekly,
        accuracy,
        exerciseProgress: {
          completed: completedExerciseIds.size,
          daily: exerciseDaily,
          records: exerciseRecords,
          pending: all(
            `SELECT e.id,e.context_id,json_extract(r.data_json,'$.title') title FROM exercises e JOIN exercise_revisions r ON r.id=(SELECT id FROM exercise_revisions WHERE exercise_id=e.id ORDER BY rowid DESC LIMIT 1) WHERE e.user_id=? AND e.archived=0 AND NOT EXISTS(SELECT 1 FROM exercise_attempts a WHERE a.user_id=e.user_id AND a.exercise_id=e.id) ORDER BY e.created_at DESC LIMIT 20`,
            user
          )
        },
        distribution,
        activity,
        agenda,
        goals: { month, target, hours: monthHours, exercises: monthExercises },
        reviewChart: {
          pending: reviews.pending || 0,
          completed: one('SELECT COUNT(*) count FROM review_events WHERE user_id=?', user).count
        },
        todayPlan: {
          hours: (dailyTimeMap.get(today) || 0) / 3600.0,
          answered: todayAnswered,
          reviews: all(
            'SELECT p.id,p.topic_id,p.due,c.title FROM review_plans p LEFT JOIN curriculum_items c ON c.id=p.topic_id WHERE p.user_id=? AND p.due<=? ORDER BY p.due LIMIT 20',
            user,
            today
          )
        },
        subjects: all(
          "SELECT id,title FROM curriculum_items WHERE user_id=? AND kind='subject' ORDER BY position LIMIT 30",
          user
        ),
        recentLessons: all(
          "SELECT id,title,updated_at FROM curriculum_items WHERE user_id=? AND kind='lesson' ORDER BY updated_at DESC LIMIT 6",
          user
        ),
        priorities: all(
          "SELECT i.id,i.title,i.priority,t.status FROM curriculum_items i LEFT JOIN curriculum_topics t ON t.item_id=i.id WHERE i.user_id=? AND i.priority IN ('high','urgent') ORDER BY CASE i.priority WHEN 'urgent' THEN 0 ELSE 1 END,i.position LIMIT 15",
          user
        ),
        pending: all(
          `SELECT a.id,e.id exercise_id,e.context_id,json_extract(r.data_json,'$.title') title,a.created_at FROM exercise_attempts a JOIN exercises e ON e.id=a.exercise_id JOIN exercise_revisions r ON r.id=a.revision_id WHERE a.user_id=? AND a.result='manual' AND NOT EXISTS(SELECT 1 FROM exercise_corrections c WHERE c.attempt_id=a.id) ORDER BY a.created_at LIMIT 10`,
          user
        ),
        pendingAssessments: all(
          'SELECT r.id,r.started_at,COUNT(*) count FROM assessment_items i JOIN assessment_runs r ON r.id=i.run_id WHERE r.user_id=? AND r.finished_at IS NOT NULL AND i.score IS NULL GROUP BY r.id LIMIT 10',
          user
        ),
        languages: areas.filter((a) => languageTitles.has(a.title)),
        records: all(
          'SELECT id,kind,title,status,source FROM learning_records WHERE user_id=? ORDER BY created_at DESC',
          user
        ),
        methodology: {
          planned:
            'Estimativas mais detalhadas disponíveis; estimativas de pais com descendentes estimados não são somadas novamente.',
          performed:
            'Tempo registrado em exercícios e sessões adicionais. Avaliações não viram horas por simples tempo de relógio.',
          activity:
            'Tentativas, revisões, sessões e última edição disponível de cada nota/aula; não é um log completo de edição.',
          accuracy:
            'Média das notas das respostas avaliadas. Avaliação parcial vale fração; pendências excluídas. Inclui itens respondidos de avaliações encerradas.'
        }
      }
    })
    .deferred()
}
