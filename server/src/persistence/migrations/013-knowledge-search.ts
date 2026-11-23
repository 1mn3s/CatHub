import type {Migration} from './types.js'
export const knowledgeSearch:Migration={version:13,name:'knowledge-search',up(db){db.exec(`
 CREATE VIRTUAL TABLE knowledge_fts USING fts5(entity_id UNINDEXED,user_id UNINDEXED,kind UNINDEXED,title,body,tags,origin UNINDEXED,created_at UNINDEXED,tokenize='unicode61 remove_diacritics 2');
 CREATE TRIGGER knowledge_note_insert AFTER INSERT ON pages BEGIN INSERT INTO knowledge_fts VALUES(new.id,new.user_id,'note',new.title,new.plain_text,new.tags_json,'library',new.created_at); END;
 CREATE TRIGGER knowledge_note_delete AFTER DELETE ON pages BEGIN DELETE FROM knowledge_fts WHERE entity_id=old.id AND kind='note'; END;
 CREATE TRIGGER knowledge_note_update AFTER UPDATE ON pages BEGIN DELETE FROM knowledge_fts WHERE entity_id=old.id AND kind='note'; INSERT INTO knowledge_fts VALUES(new.id,new.user_id,'note',new.title,new.plain_text,new.tags_json,'library',new.created_at); END;
 CREATE TRIGGER knowledge_doc_insert AFTER INSERT ON knowledge_documents BEGIN INSERT INTO knowledge_fts VALUES(new.id,new.user_id,new.kind,new.title,new.description||' '||new.extracted_text||' '||new.author||' '||new.url,new.tags_json,new.url,new.imported_at); END;
 CREATE TRIGGER knowledge_doc_delete AFTER DELETE ON knowledge_documents BEGIN DELETE FROM knowledge_fts WHERE entity_id=old.id AND kind!='note'; END;
 CREATE TRIGGER knowledge_doc_update AFTER UPDATE ON knowledge_documents BEGIN DELETE FROM knowledge_fts WHERE entity_id=old.id AND kind!='note'; INSERT INTO knowledge_fts VALUES(new.id,new.user_id,new.kind,new.title,new.description||' '||new.extracted_text||' '||new.author||' '||new.url,new.tags_json,new.url,new.imported_at); END;
 INSERT INTO knowledge_fts SELECT id,user_id,'note',title,plain_text,tags_json,'library',created_at FROM pages;
 INSERT INTO knowledge_fts SELECT id,user_id,kind,title,description||' '||extracted_text||' '||author||' '||url,tags_json,url,imported_at FROM knowledge_documents;
 `)}}
