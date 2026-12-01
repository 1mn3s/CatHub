import type { Migration } from './types.js'

export const gemini: Migration = {
  version: 22,
  name: 'gemini',
  up(db) {
    db.exec(`
      CREATE TABLE ai_settings_v22 (
        user_id TEXT PRIMARY KEY REFERENCES users(id),
        mode TEXT NOT NULL DEFAULT 'OFF' CHECK(mode IN ('OFF','LOCAL_SERVER','GEMINI')),
        endpoint TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
        consent INTEGER NOT NULL DEFAULT 0 CHECK(consent IN (0,1)),
        history_enabled INTEGER NOT NULL DEFAULT 0 CHECK(history_enabled IN (0,1)),
        updated_at TEXT NOT NULL
      );
      INSERT INTO ai_settings_v22 SELECT * FROM ai_settings;
      DROP TABLE ai_settings;
      ALTER TABLE ai_settings_v22 RENAME TO ai_settings;
    `)
  }
}
