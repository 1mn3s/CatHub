import type { Migration } from './types.js'

export const chatModelProfiles: Migration = {
  version: 9, name: 'chat-model-profiles',
  up(db) {
    db.exec(`CREATE TABLE chat_model_profiles (
      user_id TEXT NOT NULL REFERENCES users(id), endpoint TEXT NOT NULL, model TEXT NOT NULL,
      settings_json TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY(user_id,endpoint,model)
    )`)
  }
}
