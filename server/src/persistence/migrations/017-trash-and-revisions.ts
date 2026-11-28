import type { Migration } from './types.js'

export const trashAndRevisions: Migration = {
  version: 17,
  name: 'trash-and-revisions',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS trashed_pages (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        parent_id TEXT DEFAULT NULL,
        title TEXT NOT NULL,
        content_json TEXT NOT NULL,
        plain_text TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        pinned INTEGER NOT NULL DEFAULT 0,
        meta_kind TEXT DEFAULT NULL,
        meta_icon TEXT DEFAULT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_trashed_pages_user_deleted
        ON trashed_pages(user_id, deleted_at DESC);

      CREATE TABLE IF NOT EXISTS note_snapshots (
        id TEXT PRIMARY KEY,
        page_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        content_json TEXT NOT NULL,
        plain_text TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT 'auto',
        created_at TEXT NOT NULL,
        FOREIGN KEY(page_id) REFERENCES pages(id) ON DELETE CASCADE,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_note_snapshots_page_created
        ON note_snapshots(page_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_note_snapshots_user
        ON note_snapshots(user_id, page_id);
    `)
  }
}
