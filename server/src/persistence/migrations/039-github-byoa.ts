import type { Migration } from './types.js'

export const githubByoa: Migration = {
  version: 39,
  name: 'github_byoa',
  up(db) {
    db.exec(`
      CREATE TABLE github_sync_app_config (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        client_id TEXT NOT NULL,
        app_slug TEXT NOT NULL,
        revision TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE github_sync_profiles (
        local_user_id TEXT PRIMARY KEY REFERENCES users(id),
        root_user_id TEXT NOT NULL REFERENCES users(id)
      );
      INSERT INTO github_sync_profiles SELECT local_user_id,root_user_id FROM github_sync_accounts;
      -- The old shared App must not run unattended after migration. Keep notes,
      -- conflicts, history and the old baseline until an explicit new connection.
      UPDATE github_sync_config SET provider='none';
    `)
  }
}
