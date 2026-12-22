import type { Migration } from './types.js'

export const cataudio: Migration = {
  version: 40,
  name: 'cataudio',
  up(db) {
    db.exec(`
      CREATE TABLE cataudio_recordings (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        file_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'mic',
        capture_engine TEXT NOT NULL DEFAULT 'browser',
        duration_sec REAL NOT NULL DEFAULT 0,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        bitrate_kbps INTEGER NOT NULL DEFAULT 64,
        status TEXT NOT NULL DEFAULT 'ready',
        transcription_status TEXT NOT NULL DEFAULT 'none',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX idx_cataudio_recordings_user_created
        ON cataudio_recordings(user_id, created_at DESC);

      CREATE TABLE cataudio_markers (
        id TEXT PRIMARY KEY,
        recording_id TEXT NOT NULL REFERENCES cataudio_recordings(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        time_sec REAL NOT NULL,
        label TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX idx_cataudio_markers_rec_time
        ON cataudio_markers(recording_id, time_sec ASC);

      CREATE TABLE cataudio_transcriptions (
        recording_id TEXT PRIMARY KEY REFERENCES cataudio_recordings(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        model_id TEXT NOT NULL,
        model_name TEXT NOT NULL,
        requested_language TEXT NOT NULL DEFAULT 'auto',
        detected_language TEXT,
        segments_json TEXT NOT NULL,
        full_text TEXT NOT NULL,
        personal_notes TEXT NOT NULL DEFAULT '',
        duration_sec REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX idx_cataudio_transcriptions_user_updated
        ON cataudio_transcriptions(user_id, updated_at DESC);
    `)
  }
}
