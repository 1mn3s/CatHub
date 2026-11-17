import type { Migration } from './types.js'
export const assessment: Migration = {
  version: 4,
  name: 'assessment_reviews',
  up(db) {
    db.exec(`
CREATE TABLE assessments(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),context_id TEXT REFERENCES curriculum_items(id) ON DELETE SET NULL,title TEXT NOT NULL,config_json TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX idx_assessments_user ON assessments(user_id,context_id);
CREATE TABLE assessment_runs(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),assessment_id TEXT NOT NULL REFERENCES assessments(id),started_at TEXT NOT NULL,deadline TEXT,finished_at TEXT);
CREATE INDEX idx_runs_user ON assessment_runs(user_id,started_at);
CREATE TABLE assessment_items(id TEXT PRIMARY KEY,run_id TEXT NOT NULL REFERENCES assessment_runs(id),position INTEGER NOT NULL,snapshot_json TEXT NOT NULL,answer_json TEXT,score REAL CHECK(score BETWEEN 0 AND 1),UNIQUE(run_id,position));
CREATE TABLE assessment_grades(id TEXT PRIMARY KEY,item_id TEXT NOT NULL REFERENCES assessment_items(id),score REAL NOT NULL CHECK(score BETWEEN 0 AND 1),feedback TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE review_settings(user_id TEXT PRIMARY KEY REFERENCES users(id),intervals_json TEXT NOT NULL,timezone TEXT NOT NULL);
CREATE TABLE review_plans(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),topic_id TEXT REFERENCES curriculum_items(id) ON DELETE SET NULL,anchor TEXT NOT NULL,stage INTEGER NOT NULL DEFAULT 0,due TEXT,UNIQUE(user_id,topic_id));
CREATE INDEX idx_review_due ON review_plans(user_id,due);
CREATE TABLE review_events(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),plan_id TEXT NOT NULL REFERENCES review_plans(id) ON DELETE CASCADE,scheduled TEXT NOT NULL,performed TEXT NOT NULL,result REAL NOT NULL CHECK(result BETWEEN 0 AND 100),next_due TEXT);
CREATE TABLE topic_overrides(topic_id TEXT PRIMARY KEY REFERENCES curriculum_items(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id),status TEXT NOT NULL,created_at TEXT NOT NULL);
`)
  }
}
