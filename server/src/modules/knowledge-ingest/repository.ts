import { db } from '../../persistence/connection.js'
export { db }
export type DocumentRow = {id:string;user_id:string;kind:string;title:string;description:string;url:string;canonical_url:string;author:string;published_at:string;imported_at:string;updated_at:string;tags_json:string;file_id:string|null;sha256:string;extracted_text:string;text_origin:string;status:string;error:string;deleted_at:string|null}
export type FileRow = {id:string;user_id:string;sha256:string;mime:string;size:number}
export const visibleSQL = `d.deleted_at IS NULL AND (NOT EXISTS(SELECT 1 FROM knowledge_links l WHERE l.document_id=d.id) OR EXISTS(SELECT 1 FROM knowledge_links l JOIN pages p ON p.id=l.page_id WHERE l.document_id=d.id AND p.user_id=d.user_id AND NOT EXISTS(SELECT 1 FROM page_trash t WHERE t.page_id=p.id)))`
export const documents = (uid:string,trash=false) => db.prepare(`SELECT d.id,d.user_id,d.kind,d.title,d.description,d.url,d.canonical_url,d.author,d.published_at,d.imported_at,d.updated_at,d.tags_json,d.file_id,d.sha256,'' AS extracted_text,d.text_origin,d.status,d.error,d.deleted_at FROM knowledge_documents d WHERE d.user_id=? AND ${trash?'d.deleted_at IS NOT NULL':visibleSQL} ORDER BY d.imported_at DESC`).all(uid) as DocumentRow[]
export const allDocuments = (uid:string) => db.prepare('SELECT * FROM knowledge_documents WHERE user_id=? ORDER BY rowid').all(uid) as DocumentRow[]
export const document = (uid:string,id:string) => db.prepare('SELECT * FROM knowledge_documents WHERE user_id=? AND id=?').get(uid,id) as DocumentRow|undefined
export const file = (uid:string,id:string) => db.prepare('SELECT * FROM knowledge_files WHERE user_id=? AND id=?').get(uid,id) as FileRow|undefined
export const links = (id:string) => (db.prepare('SELECT page_id FROM knowledge_links WHERE document_id=?').all(id) as {page_id:string}[]).map(l=>l.page_id)
export const publicDocument = (d:DocumentRow) => {const {user_id,...rest}=d;return {...rest,fileInfo:d.file_id?(()=>{const f=file(d.user_id,d.file_id!);return f?{mime:f.mime,size:f.size}:null})():null,tags:JSON.parse(d.tags_json),pageIds:links(d.id)}}
const metadataColumns="d.id,d.user_id,d.kind,d.title,d.description,d.url,d.canonical_url,d.author,d.published_at,d.imported_at,d.updated_at,d.tags_json,d.file_id,d.sha256,'' AS extracted_text,d.text_origin,d.status,d.error,d.deleted_at"
export function documentList(uid:string,trash:boolean,offset:number,limit:number,group='all'){
 const where=`d.user_id=? AND ${trash?'d.deleted_at IS NOT NULL':visibleSQL}`+(group==='documents'?" AND d.kind IN('pdf','image','text')":group==='captures'?" AND d.kind NOT IN('pdf','image','text')":'')
 const total=(db.prepare('SELECT COUNT(*) n FROM knowledge_documents d WHERE '+where).get(uid) as {n:number}).n
 const rows=db.prepare(`SELECT ${metadataColumns},substr(d.extracted_text,1,250) preview FROM knowledge_documents d WHERE ${where} ORDER BY d.imported_at DESC,d.id LIMIT ? OFFSET ?`).all(uid,limit,offset) as (DocumentRow&{preview:string})[]
 return {documents:rows.map(d=>({...publicDocument(d),preview:d.preview})),total,offset,limit}
}
export const visibleDocument=(uid:string,id:string)=>db.prepare(`SELECT d.* FROM knowledge_documents d WHERE d.user_id=? AND d.id=? AND ${visibleSQL}`).get(uid,id) as DocumentRow|undefined
export const hasDocuments=(uid:string)=>!!db.prepare('SELECT 1 FROM knowledge_documents WHERE user_id=? LIMIT 1').get(uid)
export const documentStats=(uid:string)=>db.prepare('SELECT COUNT(*) count,COALESCE(SUM(length(CAST(extracted_text AS BLOB))+length(CAST(description AS BLOB))+length(CAST(title AS BLOB))),0) bytes FROM knowledge_documents WHERE user_id=?').get(uid) as {count:number;bytes:number}
