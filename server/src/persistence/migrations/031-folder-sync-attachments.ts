import type { Migration } from './types.js'

export const folderSyncAttachments: Migration = {
  version: 31,
  name: 'folder_sync_attachments',
  up(db) {
    db.exec(`
      ALTER TABLE folder_sync_config ADD COLUMN sync_attachments INTEGER NOT NULL DEFAULT 0 CHECK(sync_attachments IN (0,1));
      ALTER TABLE folder_sync_config ADD COLUMN max_attachment_mb INTEGER NOT NULL DEFAULT 15;
      ALTER TABLE folder_sync_config ADD COLUMN max_attachments_total_mb INTEGER NOT NULL DEFAULT 250;
    `)
  }
}
