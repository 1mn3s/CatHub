import type { Migration } from './types.js'
export const chatSources: Migration = {
  version: 15,
  name: 'chat-sources',
  up(db) {
    db.exec(
      `CREATE TABLE chat_message_sources(message_id TEXT PRIMARY KEY REFERENCES chat_messages(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,sources_json TEXT NOT NULL);`
    )
  }
}
