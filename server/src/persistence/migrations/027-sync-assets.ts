import type { Migration } from './types.js'

export const syncAssets: Migration = {
  version: 27,
  name: 'sync_assets',
  up(db) {
    const columns = db.prepare(`PRAGMA table_info(sync_config)`).all() as Array<{ name: string }>
    if (!columns.some((col) => col.name === 'sync_assets')) {
      db.exec(`ALTER TABLE sync_config ADD COLUMN sync_assets INTEGER NOT NULL DEFAULT 0;`)
    }
  }
}
