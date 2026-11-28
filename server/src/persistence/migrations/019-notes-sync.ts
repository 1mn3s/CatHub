import type { Migration } from './types.js'

export const notesSync: Migration = {
  version: 19,
  name: 'notes_sync',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sync_config (
        user_id TEXT PRIMARY KEY,
        role TEXT NOT NULL DEFAULT 'off',
        device_id TEXT NOT NULL,
        server_url TEXT NOT NULL DEFAULT '',
        server_password_hash TEXT NOT NULL DEFAULT '',
        client_password_enc TEXT NOT NULL DEFAULT '',
        e2e_enabled INTEGER NOT NULL DEFAULT 0,
        e2e_salt TEXT NOT NULL DEFAULT '',
        auto_sync_minutes INTEGER NOT NULL DEFAULT 0,
        last_sync_at TEXT DEFAULT NULL,
        last_sync_status TEXT NOT NULL DEFAULT 'idle',
        last_sync_summary TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sync_tombstones (
        user_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        deleted_at TEXT NOT NULL,
        PRIMARY KEY(user_id, entity_type, entity_id),
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sync_tombstones_user_date
        ON sync_tombstones(user_id, deleted_at);

      CREATE TABLE IF NOT EXISTS sync_history (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        direction TEXT NOT NULL,
        status TEXT NOT NULL,
        pushed INTEGER NOT NULL DEFAULT 0,
        pulled INTEGER NOT NULL DEFAULT 0,
        deleted INTEGER NOT NULL DEFAULT 0,
        conflicts INTEGER NOT NULL DEFAULT 0,
        uploads_synced INTEGER NOT NULL DEFAULT 0,
        message TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sync_history_user_date
        ON sync_history(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS sync_vault_items (
        user_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        ciphertext_json TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        deleted_at TEXT DEFAULT NULL,
        PRIMARY KEY(user_id, entity_type, entity_id),
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sync_vault_user_date
        ON sync_vault_items(user_id, updated_at);

      CREATE TRIGGER IF NOT EXISTS trg_pages_sync_delete
      AFTER DELETE ON pages
      BEGIN
        INSERT OR REPLACE INTO sync_tombstones (user_id, entity_type, entity_id, deleted_at)
        VALUES (OLD.user_id, 'page', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
      END;

      CREATE TRIGGER IF NOT EXISTS trg_pages_sync_restore
      AFTER INSERT ON pages
      BEGIN
        DELETE FROM sync_tombstones
        WHERE user_id = NEW.user_id AND entity_type = 'page' AND entity_id = NEW.id;
      END;
    `)
  }
}
