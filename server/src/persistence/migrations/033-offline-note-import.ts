import type { Migration } from './types.js'
export const offlineNoteImport: Migration = {
  version: 33, name: 'offline_note_import',
  up(db) { db.exec(`CREATE TABLE offline_note_imports (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_id TEXT NOT NULL, payload_hash TEXT NOT NULL, page_id TEXT NOT NULL,
    PRIMARY KEY(user_id,source_id)
  )`) }
}
