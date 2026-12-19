import type { Migration } from './types.js'

export const cloudStorageBackup: Migration = {
  version: 35,
  name: 'cloud_storage_backup',
  up(db) {
    db.exec(`CREATE TABLE cloud_storage_backup_config (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL CHECK(provider IN ('supabase', 'firebase')),
      config_json TEXT NOT NULL DEFAULT '{}',
      secret_blob TEXT NOT NULL DEFAULT '',
      last_tested_at TEXT,
      last_push_at TEXT,
      last_restore_at TEXT,
      last_status TEXT NOT NULL DEFAULT 'idle',
      last_summary TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, provider)
    )`)
  }
}
