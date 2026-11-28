import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_DIR, UPLOAD_DIR } from '../config.js'
import { migrate } from './migrations/index.js'

mkdirSync(UPLOAD_DIR, { recursive: true })
export const db = new Database(join(DATA_DIR, 'study-hub.sqlite'))
db.pragma('journal_mode = WAL')
db.pragma('synchronous = NORMAL')
db.pragma('foreign_keys = ON')
db.pragma('busy_timeout = 5000')
db.pragma('cache_size = -64000')
db.pragma('temp_store = MEMORY')
db.pragma('mmap_size = 268435456')

const statementCache = new Map<string, Database.Statement>()
export function stmt(sql: string) {
  let prepared = statementCache.get(sql)
  if (!prepared) {
    prepared = db.prepare(sql)
    statementCache.set(sql, prepared)
  }
  return prepared
}

export function closeDb() {
  if (!db.open) return
  try {
    db.pragma('optimize')
  } catch {}
  statementCache.clear()
  db.close()
}

try {
  migrate(db)
} catch (error) {
  db.close()
  throw error
}
