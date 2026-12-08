import type { Migration } from './types.js'

export const folderSyncSelective: Migration = {
  version: 32,
  name: 'folder_sync_selective',
  up(db) {
    db.exec(`
      ALTER TABLE folder_sync_config ADD COLUMN selective_json TEXT NOT NULL DEFAULT '{}';
    `)
  }
}
