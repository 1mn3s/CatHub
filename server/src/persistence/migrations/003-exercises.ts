import type { Migration } from './types.js'
export const exercises: Migration = {
  version: 3,
  name: 'exercises',
  up(db) {
    db.exec(`
CREATE TABLE exercises(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),context_id TEXT REFERENCES curriculum_items(id) ON DELETE SET NULL,archived INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL);
CREATE INDEX idx_exercises_user ON exercises(user_id,context_id);
CREATE TABLE exercise_revisions(id TEXT PRIMARY KEY,exercise_id TEXT NOT NULL REFERENCES exercises(id),data_json TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX idx_exercise_revisions ON exercise_revisions(exercise_id,created_at);
CREATE TABLE exercise_attempts(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),exercise_id TEXT NOT NULL REFERENCES exercises(id),revision_id TEXT NOT NULL REFERENCES exercise_revisions(id),answer_json TEXT NOT NULL,seconds INTEGER NOT NULL CHECK(seconds>=0),result TEXT NOT NULL CHECK(result IN ('correct','incorrect','manual')),created_at TEXT NOT NULL);
CREATE INDEX idx_attempts_user ON exercise_attempts(user_id,exercise_id,created_at);
CREATE TABLE exercise_corrections(id TEXT PRIMARY KEY,attempt_id TEXT NOT NULL REFERENCES exercise_attempts(id),data_json TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('corrected','review','mastered')),created_at TEXT NOT NULL);
CREATE INDEX idx_corrections_attempt ON exercise_corrections(attempt_id,created_at);
`)
  }
}
