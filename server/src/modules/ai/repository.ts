import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import type { AISettings } from './types.js'

export const offSettings = (): AISettings => ({
  mode: 'OFF',
  endpoint: '',
  model: '',
  consent: false,
  historyEnabled: false
})
export function readSettings(uid: string): AISettings {
  const row = db
    .prepare('SELECT mode,endpoint,model,consent,history_enabled FROM ai_settings WHERE user_id=?')
    .get(uid) as
    | {
        mode: AISettings['mode']
        endpoint: string
        model: string
        consent: number
        history_enabled: number
      }
    | undefined
  return row
    ? {
        mode: row.mode,
        endpoint: row.endpoint,
        model: row.model,
        consent: !!row.consent,
        historyEnabled: !!row.history_enabled
      }
    : offSettings()
}
export function writeSettings(uid: string, settings: AISettings) {
  db.prepare(
    `INSERT INTO ai_settings VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET mode=excluded.mode,endpoint=excluded.endpoint,model=excluded.model,consent=excluded.consent,history_enabled=excluded.history_enabled,updated_at=excluded.updated_at`
  ).run(
    uid,
    settings.mode,
    settings.endpoint,
    settings.model,
    +settings.consent,
    +settings.historyEnabled,
    new Date().toISOString()
  )
}
export function history(uid: string) {
  return db
    .prepare(
      'SELECT id,prompt,response,model,created_at AS createdAt FROM ai_history WHERE user_id=? ORDER BY created_at,id'
    )
    .all(uid)
}
export function saveExchange(uid: string, prompt: string, response: string, model: string) {
  db.transaction(() => {
    db.prepare('INSERT INTO ai_history VALUES(?,?,?,?,?,?)').run(
      randomUUID(),
      uid,
      prompt,
      response,
      model,
      new Date().toISOString()
    )
    db.prepare(
      'DELETE FROM ai_history WHERE user_id=? AND id NOT IN (SELECT id FROM ai_history WHERE user_id=? ORDER BY created_at DESC,rowid DESC LIMIT 50)'
    ).run(uid, uid)
  })()
}
export function deleteData(uid: string) {
  db.transaction(() => {
    db.prepare('DELETE FROM ai_history WHERE user_id=?').run(uid)
    db.prepare('DELETE FROM ai_settings WHERE user_id=?').run(uid)
  })()
}
