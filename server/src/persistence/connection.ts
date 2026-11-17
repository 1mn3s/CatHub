import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_DIR, UPLOAD_DIR } from '../config.js'
import { migrate } from './migrations/index.js'

mkdirSync(UPLOAD_DIR, { recursive: true })
export const db = new Database(join(DATA_DIR, 'study-hub.sqlite'))
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')
db.pragma('busy_timeout = 5000')
try {
  migrate(db)
} catch (error) {
  db.close()
  throw error
}
