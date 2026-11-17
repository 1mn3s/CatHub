import type { Migration } from './types.js'
export const dashboard: Migration = {
  version: 5,
  name: 'dashboard',
  up(db) {
    db.exec(`
CREATE TABLE study_sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),context_id TEXT REFERENCES curriculum_items(id) ON DELETE SET NULL,studied_at TEXT NOT NULL,minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 1440),note TEXT NOT NULL);
CREATE INDEX idx_study_time ON study_sessions(user_id,studied_at);
CREATE TABLE monthly_goals(user_id TEXT NOT NULL REFERENCES users(id),month TEXT NOT NULL,minutes INTEGER NOT NULL CHECK(minutes>=0),exercises INTEGER NOT NULL CHECK(exercises>=0),PRIMARY KEY(user_id,month));
CREATE TABLE learning_records(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('project','certification')),title TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('planned','active','completed')),source TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX idx_records_user ON learning_records(user_id,kind,status);
CREATE INDEX idx_exercise_activity ON exercise_attempts(user_id,created_at);
CREATE INDEX idx_review_activity ON review_events(user_id,performed);
CREATE INDEX idx_lesson_activity ON curriculum_items(user_id,kind,updated_at);
CREATE VIEW dashboard_observations AS
SELECT a.user_id,e.context_id,a.created_at AS recorded_at,
 CASE WHEN a.result='correct' THEN 1.0 WHEN a.result='incorrect' THEN 0.0
 ELSE CASE json_extract((SELECT c.data_json FROM exercise_corrections c WHERE c.attempt_id=a.id ORDER BY c.rowid DESC LIMIT 1),'$.assessment') WHEN 'correct' THEN 1.0 WHEN 'partial' THEN 0.5 WHEN 'incorrect' THEN 0.0 ELSE NULL END END AS score,
 a.exercise_id AS question_key,a.seconds AS seconds
 FROM exercise_attempts a JOIN exercises e ON e.id=a.exercise_id
UNION ALL
SELECT r.user_id,t.context_id,r.finished_at,i.score,json_extract(i.snapshot_json,'$.id'),0
 FROM assessment_items i JOIN assessment_runs r ON r.id=i.run_id JOIN assessments t ON t.id=r.assessment_id
 WHERE r.finished_at IS NOT NULL AND i.answer_json IS NOT NULL;
CREATE VIEW dashboard_time AS
 SELECT user_id,context_id,studied_at AS recorded_at,minutes*60 AS seconds FROM study_sessions
 UNION ALL SELECT a.user_id,e.context_id,a.created_at,a.seconds FROM exercise_attempts a JOIN exercises e ON e.id=a.exercise_id;
CREATE VIEW dashboard_activity AS
 SELECT user_id,studied_at AS recorded_at,'study' AS kind FROM study_sessions
 UNION ALL SELECT user_id,created_at,'exercise' FROM exercise_attempts
 UNION ALL SELECT user_id,finished_at,'assessment' FROM assessment_runs WHERE finished_at IS NOT NULL
 UNION ALL SELECT user_id,performed,'review' FROM review_events
 UNION ALL SELECT user_id,updated_at,'page_latest_edit' FROM pages
 UNION ALL SELECT user_id,updated_at,'lesson_latest_edit' FROM curriculum_items WHERE kind='lesson';
`)
  }
}
