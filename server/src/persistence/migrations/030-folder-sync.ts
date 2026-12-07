import type { Migration } from './types.js'
export const folderSync: Migration = {
  version: 30,
  name: 'folder_sync',
  up(db) {
    db.exec(`CREATE TABLE folder_sync_config (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      target_dir TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      device_id TEXT NOT NULL,
      baseline_json TEXT NOT NULL DEFAULT '{}',
      auto_sync_enabled INTEGER NOT NULL DEFAULT 0 CHECK(auto_sync_enabled IN (0,1)),
      last_sync_at TEXT,
      last_status TEXT NOT NULL DEFAULT 'ready',
      last_summary TEXT NOT NULL DEFAULT ''
    )`)
  }
}
