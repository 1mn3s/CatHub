import type { Migration } from './types.js'

export const driveVaultAndLock: Migration = {
  version: 21,
  name: 'drive_vault_and_lock',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS local_lock_settings (
        user_id TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 0,
        password_hash TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS drive_vault_configs (
        user_id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL DEFAULT '',
        client_secret_sealed TEXT NOT NULL DEFAULT '',
        refresh_token_sealed TEXT NOT NULL DEFAULT '',
        access_token_sealed TEXT NOT NULL DEFAULT '',
        access_token_expires_at INTEGER NOT NULL DEFAULT 0,
        account_email TEXT NOT NULL DEFAULT '',
        folder_id TEXT NOT NULL DEFAULT '',
        folder_name TEXT NOT NULL DEFAULT 'CatHub Vault',
        last_backup_at TEXT DEFAULT NULL,
        last_backup_file_id TEXT DEFAULT NULL,
        last_error TEXT DEFAULT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `)
  }
}
