import type { Migration } from './types.js'

export const chat: Migration = {
  version: 8,
  name: 'chat',
  up(db) {
    db.exec(`
CREATE TABLE chat_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  mode TEXT NOT NULL DEFAULT 'OFF' CHECK(mode IN ('OFF','LOCAL_SERVER')),
  endpoint TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
  consent INTEGER NOT NULL DEFAULT 0 CHECK(consent IN (0,1)),
  persistence_enabled INTEGER NOT NULL DEFAULT 0 CHECK(persistence_enabled IN (0,1)),
  updated_at TEXT NOT NULL
);
CREATE TABLE chat_conversations (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL, model TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(id,user_id)
);
CREATE INDEX chat_conversations_owner ON chat_conversations(user_id,updated_at,id);
CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, user_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK(position > 0),
  role TEXT NOT NULL CHECK(role IN ('user','assistant')),
  content TEXT NOT NULL, model TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  FOREIGN KEY(conversation_id,user_id) REFERENCES chat_conversations(id,user_id) ON DELETE CASCADE,
  UNIQUE(conversation_id,position)
);
CREATE INDEX chat_messages_owner ON chat_messages(user_id,conversation_id,position);
`)
  }
}
