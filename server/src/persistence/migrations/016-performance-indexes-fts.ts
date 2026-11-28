import type { Migration } from './types.js'

export const performanceIndexesFts: Migration = {
  version: 16,
  name: 'performance-indexes-fts',
  up(db) {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_assessment_grades_item ON assessment_grades(item_id);
      CREATE INDEX IF NOT EXISTS idx_uploads_user_created ON uploads(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_pages_user_pinned_updated ON pages(user_id, pinned DESC, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_assessment_runs_user_finished ON assessment_runs(user_id, finished_at);
      CREATE INDEX IF NOT EXISTS idx_assessment_items_run_score ON assessment_items(run_id, score);
      CREATE INDEX IF NOT EXISTS idx_topic_overrides_user ON topic_overrides(user_id, topic_id);
      CREATE INDEX IF NOT EXISTS idx_exercise_revisions_ex_rowid ON exercise_revisions(exercise_id);

      CREATE TABLE IF NOT EXISTS knowledge_fts_map (
        fts_rowid INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        UNIQUE(kind, entity_id)
      );

      DELETE FROM knowledge_fts_map;
      INSERT OR REPLACE INTO knowledge_fts_map(fts_rowid, kind, entity_id)
        SELECT rowid, kind, entity_id FROM knowledge_fts;

      DROP TRIGGER IF EXISTS knowledge_note_insert;
      DROP TRIGGER IF EXISTS knowledge_note_delete;
      DROP TRIGGER IF EXISTS knowledge_note_update;
      DROP TRIGGER IF EXISTS knowledge_doc_insert;
      DROP TRIGGER IF EXISTS knowledge_doc_delete;
      DROP TRIGGER IF EXISTS knowledge_doc_update;

      CREATE TRIGGER knowledge_note_insert AFTER INSERT ON pages BEGIN
        INSERT OR REPLACE INTO knowledge_fts_map(kind, entity_id) VALUES('note', new.id);
        INSERT INTO knowledge_fts(rowid, entity_id, user_id, kind, title, body, tags, origin, created_at)
        SELECT fts_rowid, new.id, new.user_id, 'note', new.title, new.plain_text, new.tags_json, 'library', new.created_at
        FROM knowledge_fts_map WHERE kind='note' AND entity_id=new.id;
      END;

      CREATE TRIGGER knowledge_note_delete AFTER DELETE ON pages BEGIN
        DELETE FROM knowledge_fts WHERE rowid=(SELECT fts_rowid FROM knowledge_fts_map WHERE kind='note' AND entity_id=old.id);
        DELETE FROM knowledge_fts_map WHERE kind='note' AND entity_id=old.id;
      END;

      CREATE TRIGGER knowledge_note_update AFTER UPDATE OF title, plain_text, tags_json ON pages BEGIN
        DELETE FROM knowledge_fts WHERE rowid=(SELECT fts_rowid FROM knowledge_fts_map WHERE kind='note' AND entity_id=old.id);
        INSERT OR REPLACE INTO knowledge_fts_map(kind, entity_id) VALUES('note', new.id);
        INSERT INTO knowledge_fts(rowid, entity_id, user_id, kind, title, body, tags, origin, created_at)
        SELECT fts_rowid, new.id, new.user_id, 'note', new.title, new.plain_text, new.tags_json, 'library', new.created_at
        FROM knowledge_fts_map WHERE kind='note' AND entity_id=new.id;
      END;

      CREATE TRIGGER knowledge_doc_insert AFTER INSERT ON knowledge_documents BEGIN
        INSERT OR REPLACE INTO knowledge_fts_map(kind, entity_id) VALUES(new.kind, new.id);
        INSERT INTO knowledge_fts(rowid, entity_id, user_id, kind, title, body, tags, origin, created_at)
        SELECT fts_rowid, new.id, new.user_id, new.kind, new.title, new.description||' '||new.extracted_text||' '||new.author||' '||new.url, new.tags_json, new.url, new.imported_at
        FROM knowledge_fts_map WHERE kind=new.kind AND entity_id=new.id;
      END;

      CREATE TRIGGER knowledge_doc_delete AFTER DELETE ON knowledge_documents BEGIN
        DELETE FROM knowledge_fts WHERE rowid=(SELECT fts_rowid FROM knowledge_fts_map WHERE kind=old.kind AND entity_id=old.id);
        DELETE FROM knowledge_fts_map WHERE kind=old.kind AND entity_id=old.id;
      END;

      CREATE TRIGGER knowledge_doc_update AFTER UPDATE OF kind, title, description, extracted_text, author, url, tags_json ON knowledge_documents BEGIN
        DELETE FROM knowledge_fts WHERE rowid=(SELECT fts_rowid FROM knowledge_fts_map WHERE kind=old.kind AND entity_id=old.id);
        DELETE FROM knowledge_fts_map WHERE kind=old.kind AND entity_id=old.id;
        INSERT OR REPLACE INTO knowledge_fts_map(kind, entity_id) VALUES(new.kind, new.id);
        INSERT INTO knowledge_fts(rowid, entity_id, user_id, kind, title, body, tags, origin, created_at)
        SELECT fts_rowid, new.id, new.user_id, new.kind, new.title, new.description||' '||new.extracted_text||' '||new.author||' '||new.url, new.tags_json, new.url, new.imported_at
        FROM knowledge_fts_map WHERE kind=new.kind AND entity_id=new.id;
      END;
    `)
  }
}
