import type { Migration } from './types.js'
export const cloudAutoSync: Migration = {
  version: 29,
  name: 'cloud_auto_sync',
  up(db) {
    db.exec(
      'ALTER TABLE cloud_sync_config ADD COLUMN auto_sync_enabled INTEGER NOT NULL DEFAULT 0 CHECK(auto_sync_enabled IN (0,1))'
    )
  }
}
