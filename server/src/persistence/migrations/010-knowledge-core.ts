import type { Migration } from './types.js'
export const knowledgeCore: Migration = {
  version: 10,
  name: 'knowledge-core',
  up(db) {
    db.exec(`
    CREATE TABLE page_trash (
      page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      batch_id TEXT NOT NULL, deleted_at TEXT NOT NULL
    );
    CREATE INDEX idx_trash_owner ON page_trash(user_id,batch_id);
    CREATE TABLE page_revisions (
      id TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, snapshot_json TEXT NOT NULL, fingerprint TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_revisions_owner_page ON page_revisions(user_id,page_id,created_at);
  `)
  }
}
