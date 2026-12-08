import type { Migration } from './types.js'

export const analysisNotebooks: Migration = {
  version: 34, name: 'analysis-notebooks',
  up(db) {
    db.exec(`
      CREATE TABLE analysis_notebooks (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL, embedding_endpoint TEXT NOT NULL DEFAULT '', embedding_model TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX analysis_notebook_owner ON analysis_notebooks(user_id,updated_at);
      CREATE TABLE analysis_sources (
        id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL REFERENCES analysis_notebooks(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('text','pdf','note','document')), original_id TEXT,
        title TEXT NOT NULL, text TEXT NOT NULL, text_length INTEGER NOT NULL, asset_url TEXT NOT NULL DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'queued',
        cursor INTEGER NOT NULL DEFAULT 0, chunk_count INTEGER NOT NULL DEFAULT 0,
        semantic_status TEXT NOT NULL DEFAULT 'off', error TEXT NOT NULL DEFAULT '',
        digest TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX analysis_source_notebook ON analysis_sources(notebook_id);
      CREATE TABLE analysis_chunks (
        id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES analysis_sources(id) ON DELETE CASCADE,
        ordinal INTEGER NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL,
        page INTEGER, line INTEGER NOT NULL, section TEXT NOT NULL, text TEXT NOT NULL,
        embedding_json TEXT, UNIQUE(source_id,ordinal)
      );
      CREATE VIRTUAL TABLE analysis_chunks_fts USING fts5(chunk_id UNINDEXED,text,tokenize='unicode61 remove_diacritics 2');
      CREATE TRIGGER analysis_chunk_insert AFTER INSERT ON analysis_chunks BEGIN
        INSERT INTO analysis_chunks_fts VALUES(new.id,new.text);
      END;
      CREATE TRIGGER analysis_chunk_delete AFTER DELETE ON analysis_chunks BEGIN
        DELETE FROM analysis_chunks_fts WHERE chunk_id=old.id;
      END;
      ALTER TABLE chat_conversations ADD COLUMN notebook_id TEXT REFERENCES analysis_notebooks(id) ON DELETE SET NULL;
    `)
  }
}
