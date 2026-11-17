import type { Migration } from './types.js'
export const curriculumImport: Migration = {
  version: 6,
  name: 'curriculum_import',
  up(db) {
    db.exec(`
CREATE TABLE curriculum_import_sources(user_id TEXT NOT NULL REFERENCES users(id),source_key TEXT NOT NULL,external_id TEXT NOT NULL,item_id TEXT REFERENCES curriculum_items(id) ON DELETE SET NULL,source_json TEXT NOT NULL,baseline_json TEXT NOT NULL,imported_at TEXT NOT NULL,PRIMARY KEY(user_id,source_key,external_id),UNIQUE(item_id));
CREATE INDEX idx_import_items ON curriculum_import_sources(user_id,item_id);
CREATE TABLE curriculum_import_nodes(user_id TEXT NOT NULL REFERENCES users(id),source_key TEXT NOT NULL,path TEXT NOT NULL,item_id TEXT REFERENCES curriculum_items(id) ON DELETE SET NULL,PRIMARY KEY(user_id,source_key,path));
`)
  }
}
