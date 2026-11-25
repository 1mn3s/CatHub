import type {Migration} from './types.js'
export const knowledgeMcp:Migration={version:14,name:'knowledge-mcp',up(db){db.exec(`CREATE TABLE knowledge_mcp_settings(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)));`)}}
