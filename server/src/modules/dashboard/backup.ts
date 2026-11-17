import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { object } from '../curriculum/validation.js'
import { session, goal, record } from './service.js'
export function exportDashboard(user: string) {
  return {
    sessions: db.prepare('SELECT * FROM study_sessions WHERE user_id=?').all(user),
    goals: db.prepare('SELECT * FROM monthly_goals WHERE user_id=?').all(user),
    records: db.prepare('SELECT * FROM learning_records WHERE user_id=?').all(user)
  }
}
export function importDashboard(user: string, input: unknown, contexts: Map<string, string>) {
  if (input === undefined) return
  const d = object(input)
  for (const key of ['sessions', 'goals', 'records'])
    if (!Array.isArray(d[key]) || (d[key] as unknown[]).length > 50000)
      throw new AppError('Dashboard inválido no backup', 400)
  for (const r of d.sessions as any[]) {
    const context = r.context_id === null ? null : contexts.get(r.context_id)
    if (context === undefined) throw new AppError('Contexto de sessão ausente', 400)
    session(user, {
      contextId: context,
      studiedAt: r.studied_at,
      minutes: r.minutes,
      note: r.note
    })
  }
  for (const r of d.goals as any[])
    if (!db.prepare('SELECT 1 FROM monthly_goals WHERE user_id=? AND month=?').get(user, r.month))
      goal(user, r)
  for (const r of d.records as any[]) record(user, r)
}
