import type {Migration} from './types.js'
export const knowledgeAccess:Migration={version:12,name:'knowledge-access',up(db){db.exec(`
 CREATE TABLE knowledge_credentials(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash TEXT NOT NULL UNIQUE,label TEXT NOT NULL,scopes_json TEXT NOT NULL,resources_json TEXT NOT NULL,origin TEXT NOT NULL,expires_at INTEGER NOT NULL,revoked_at TEXT,created_at TEXT NOT NULL);
 CREATE TABLE knowledge_access_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,credential_id TEXT NOT NULL,user_id TEXT NOT NULL,action TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE INDEX idx_knowledge_audit ON knowledge_access_audit(credential_id,created_at);
 `)}}
