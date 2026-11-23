import { db } from '../../persistence/connection.js'
export { db }
export type DocumentRow = {id:string;user_id:string;kind:string;title:string;description:string;url:string;canonical_url:string;author:string;published_at:string;imported_at:string;updated_at:string;tags_json:string;file_id:string|null;sha256:string;extracted_text:string;text_origin:string;status:string;error:string;deleted_at:string|null}
export type FileRow = {id:string;user_id:string;sha256:string;mime:string;size:number}
export const visibleSQL = `d.deleted_at IS NULL AND (NOT EXISTS(SELECT 1 FROM knowledge_links l WHERE l.document_id=d.id) OR EXISTS(SELECT 1 FROM knowledge_links l JOIN pages p ON p.id=l.page_id WHERE l.document_id=d.id AND p.user_id=d.user_id AND NOT EXISTS(SELECT 1 FROM page_trash t WHERE t.page_id=p.id)))`
export const documents = (uid:string,trash=false) => db.prepare(`SELECT d.* FROM knowledge_documents d WHERE d.user_id=? AND ${trash?'d.deleted_at IS NOT NULL':visibleSQL} ORDER BY d.imported_at DESC`).all(uid) as DocumentRow[]
export const allDocuments = (uid:string) => db.prepare('SELECT * FROM knowledge_documents WHERE user_id=? ORDER BY rowid').all(uid) as DocumentRow[]
export const document = (uid:string,id:string) => db.prepare('SELECT * FROM knowledge_documents WHERE user_id=? AND id=?').get(uid,id) as DocumentRow|undefined
export const file = (uid:string,id:string) => db.prepare('SELECT * FROM knowledge_files WHERE user_id=? AND id=?').get(uid,id) as FileRow|undefined
export const links = (id:string) => (db.prepare('SELECT page_id FROM knowledge_links WHERE document_id=?').all(id) as {page_id:string}[]).map(l=>l.page_id)
export const publicDocument = (d:DocumentRow) => {const {user_id,...rest}=d;return {...rest,tags:JSON.parse(d.tags_json),pageIds:links(d.id)}}
