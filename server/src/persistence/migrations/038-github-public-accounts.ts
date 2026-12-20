import type { Migration } from './types.js'

export const githubPublicAccounts: Migration = {
  version: 38,
  name: 'github_public_accounts',
  up(db) {
    db.exec(`
      ALTER TABLE github_sync_config ADD COLUMN github_account_id TEXT;
      ALTER TABLE github_sync_config ADD COLUMN repository_id TEXT;
      CREATE TABLE github_sync_accounts (
        root_user_id TEXT NOT NULL REFERENCES users(id),
        account_id TEXT NOT NULL,
        local_user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
        login TEXT NOT NULL,
        PRIMARY KEY(root_user_id,account_id)
      );
      CREATE TABLE github_sync_profile_selection (
        root_user_id TEXT PRIMARY KEY REFERENCES users(id),
        active_user_id TEXT NOT NULL REFERENCES users(id)
      );
    `)
  }
}
