import type { Migration } from './types.js'

export const personalCloud: Migration = {
  version: 28,
  name: 'personal_cloud',
  up(db) {
    db.exec(`CREATE TABLE cloud_sync_config (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      project_url TEXT NOT NULL,
      publishable_key TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      email TEXT NOT NULL,
      secret_blob TEXT NOT NULL,
      baseline_json TEXT NOT NULL DEFAULT '{}',
      last_sync_at TEXT,
      last_status TEXT NOT NULL DEFAULT 'ready',
      last_summary TEXT NOT NULL DEFAULT ''
    )`)
  }
}
