import type { Migration } from './types.js'
export const knowledgeIngest: Migration = {
  version: 11, name: 'knowledge-ingest',
  up(db) { db.exec(`
    CREATE TABLE knowledge_files (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sha256 TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
      UNIQUE(user_id,sha256)
    );
    CREATE TABLE knowledge_documents (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '', canonical_url TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '', published_at TEXT NOT NULL DEFAULT '',
      imported_at TEXT NOT NULL, updated_at TEXT NOT NULL, tags_json TEXT NOT NULL DEFAULT '[]',
      file_id TEXT REFERENCES knowledge_files(id), sha256 TEXT NOT NULL,
      extracted_text TEXT NOT NULL DEFAULT '', text_origin TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', error TEXT NOT NULL DEFAULT '',
      deleted_at TEXT, UNIQUE(user_id,kind,sha256)
    );
    CREATE TABLE knowledge_links (
      document_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
      page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      PRIMARY KEY(document_id,page_id)
    );
    CREATE INDEX idx_knowledge_owner ON knowledge_documents(user_id,deleted_at,imported_at);
  `) }
}
