import type { Migration } from './types.js'

export const installedPluginPackages: Migration = {
  version: 25,
  name: 'installed_plugin_packages',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS installed_plugins (
        user_id TEXT NOT NULL,
        plugin_id TEXT NOT NULL,
        version TEXT NOT NULL,
        manifest_json TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        source_kind TEXT NOT NULL DEFAULT 'import',
        source_url TEXT DEFAULT NULL,
        install_dir TEXT NOT NULL,
        entry_file TEXT NOT NULL DEFAULT 'index.html',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        installed_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, plugin_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_installed_plugins_user
        ON installed_plugins(user_id, installed_at DESC);

      CREATE TABLE IF NOT EXISTS plugin_catalog_settings (
        user_id TEXT PRIMARY KEY,
        catalog_url TEXT DEFAULT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `)
  }
}
