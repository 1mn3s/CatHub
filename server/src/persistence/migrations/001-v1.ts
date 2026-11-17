import type { Migration } from './types.js'

// Baseline aditiva: adota bancos V1 sem alterar linhas existentes.
export const baseline: Migration = {
  version: 1,
  name: 'v1_baseline',
  up(db) {
    db.exec(`
 CREATE TABLE IF NOT EXISTS users (
   id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE,
   password_hash TEXT NOT NULL, created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS sessions (
   token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
   expires_at INTEGER NOT NULL
 );
 CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
 CREATE TABLE IF NOT EXISTS pages (
   id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
   parent_id TEXT REFERENCES pages(id) ON DELETE SET NULL,
   title TEXT NOT NULL, content_json TEXT NOT NULL, plain_text TEXT NOT NULL DEFAULT '',
   tags_json TEXT NOT NULL DEFAULT '[]', pinned INTEGER NOT NULL DEFAULT 0,
   created_at TEXT NOT NULL, updated_at TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS idx_pages_user_parent ON pages(user_id,parent_id);
 CREATE INDEX IF NOT EXISTS idx_pages_user_updated ON pages(user_id,updated_at);
 CREATE TABLE IF NOT EXISTS uploads (
   id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
   original_name TEXT NOT NULL, stored_name TEXT NOT NULL,
   mime TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL
 );
`)
  }
}
