import type { Migration } from './types.js'

export const ai: Migration = {
  version: 7,
  name: 'ai',
  up(db) {
    db.exec(`
CREATE TABLE ai_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  mode TEXT NOT NULL DEFAULT 'OFF' CHECK(mode IN ('OFF','LOCAL_SERVER')),
  endpoint TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
  consent INTEGER NOT NULL DEFAULT 0 CHECK(consent IN (0,1)),
  history_enabled INTEGER NOT NULL DEFAULT 0 CHECK(history_enabled IN (0,1)),
  updated_at TEXT NOT NULL
);
CREATE TABLE ai_history (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  prompt TEXT NOT NULL, response TEXT NOT NULL, model TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX ai_history_owner ON ai_history(user_id,created_at);
`)
  }
}
