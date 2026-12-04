import type { Migration } from './types.js'

export const pluginEcosystemResources: Migration = {
  version: 24,
  name: 'plugin_ecosystem_resources',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS resource_settings (
        user_id TEXT PRIMARY KEY,
        storage_dir TEXT DEFAULT NULL,
        max_disk_mb INTEGER NOT NULL DEFAULT 10240,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS installed_resources (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        plugin_id TEXT NOT NULL,
        name TEXT NOT NULL,
        version TEXT NOT NULL,
        license TEXT NOT NULL,
        source_url TEXT DEFAULT NULL,
        file_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT DEFAULT NULL,
        verified INTEGER NOT NULL DEFAULT 0,
        source_kind TEXT NOT NULL DEFAULT 'download',
        installed_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_installed_resources_plugin
        ON installed_resources(user_id, plugin_id);
    `)
  }
}
