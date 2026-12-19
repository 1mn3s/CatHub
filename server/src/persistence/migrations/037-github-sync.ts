import type { Migration } from './types.js'

export const githubSync: Migration = {
  version: 37,
  name: 'github_sync',
  up(db) {
    db.exec(`
      CREATE TABLE github_sync_config (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        provider TEXT NOT NULL DEFAULT 'none' CHECK(provider IN ('none','github')),
        repository TEXT, branch TEXT, workspace_id TEXT,
        device_id TEXT NOT NULL, config_json TEXT NOT NULL DEFAULT '{}',
        baseline_json TEXT NOT NULL DEFAULT '{}', last_sync_at TEXT, confirmed_head TEXT
      );
      CREATE TABLE github_sync_policies (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        attachment_id TEXT NOT NULL, policy TEXT NOT NULL CHECK(policy IN ('inherit','include','local-only')),
        PRIMARY KEY(user_id,attachment_id)
      );
      CREATE TABLE github_sync_conflicts (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        note_id TEXT NOT NULL, local_json TEXT NOT NULL, remote_json TEXT NOT NULL,
        remote_hash TEXT NOT NULL, resolution TEXT,
        UNIQUE(user_id,note_id)
      );
      CREATE TABLE github_sync_exports (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        destination TEXT NOT NULL, note_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
        metadata_json TEXT NOT NULL,
        PRIMARY KEY(user_id,destination,note_id)
      );
    `)
  }
}
