import {getPage} from '../library/repository.js'
import {db} from '../../persistence/connection.js'
import {AppError} from '../../http/errors.js'
import {visibleSQL} from '../knowledge-ingest/repository.js'
export type SearchQuery={q?:string;kind?:string;origin?:string;folder?:string;from?:string;to?:string;offset?:string;limit?:string}
export function search(uid:string,b:SearchQuery,resourceIds?:string[]){
 const q=String(b.q||'').trim();if(!q||q.length>200||q.includes('\0'))throw new AppError('Busca deve ter entre 1 e 200 caracteres',400)
 const tokens=q.match(/"[^"]+"|[^\s]+/g)||[],match=tokens.map(t=>'"'+t.replace(/^"|"$/g,'').replaceAll('"','""')+'"').join(' AND ')
 const offset=Number(b.offset||0),limit=Number(b.limit||30);if(!Number.isInteger(offset)||offset<0||offset>100000||!Number.isInteger(limit)||limit<1||limit>100)throw new AppError('Paginacao invalida',400)
 let where=`knowledge_fts MATCH ? AND knowledge_fts.user_id=? AND ((kind='note' AND EXISTS(SELECT 1 FROM pages p WHERE p.id=entity_id AND p.user_id=? AND NOT EXISTS(SELECT 1 FROM page_trash t WHERE t.page_id=p.id))) OR (kind!='note' AND EXISTS(SELECT 1 FROM knowledge_documents d WHERE d.id=entity_id AND d.user_id=? AND ${visibleSQL})))`,args:unknown[]=[match,uid,uid,uid]
 if(b.kind){if(!['note','article','selection','page','bookmark','quick-note','pdf','image','text'].includes(b.kind))throw new AppError('Tipo invalido',400);where+=' AND kind=?';args.push(b.kind)}
 if(b.origin){if(b.origin.length>2048)throw new AppError('Origem invalida',400);where+=' AND origin LIKE ? ESCAPE \'\\\'';args.push('%'+b.origin.replace(/[\\%_]/g,c=>'\\'+c)+'%')}
 for(const [key,op] of [['from','>='],['to','<=']] as const)if(b[key]){if(!/^\d{4}-\d{2}-\d{2}$/.test(b[key]!))throw new AppError('Data invalida',400);where+=` AND created_at ${op} ?`;args.push(b[key]+(key==='to'?'T23:59:59.999Z':'T00:00:00.000Z'))}
 if(b.folder&&!getPage(b.folder,uid))throw new AppError('Pasta nao encontrada',404)
 if(b.folder){where+=` AND (entity_id IN (SELECT id FROM folder_scope) OR EXISTS(SELECT 1 FROM knowledge_links l WHERE l.document_id=entity_id AND l.page_id IN(SELECT id FROM folder_scope)))`}
 if(resourceIds){if(!resourceIds.length)return {results:[],total:0,offset,limit};where+=` AND entity_id IN (${resourceIds.map(()=>'?').join(',')})`;args.push(...resourceIds)}
 const prefix=b.folder?'WITH RECURSIVE folder_scope(id) AS (SELECT id FROM pages WHERE id=? AND user_id=? UNION SELECT p.id FROM pages p JOIN folder_scope f ON p.parent_id=f.id WHERE p.user_id=? AND NOT EXISTS(SELECT 1 FROM page_trash t WHERE t.page_id=p.id)) ':''
 const parameters=b.folder?[b.folder,uid,uid,...args]:args
 const total=(db.prepare(prefix+'SELECT COUNT(*) n FROM knowledge_fts WHERE '+where).get(...parameters) as {n:number}).n
 const results=db.prepare(prefix+`SELECT entity_id id,kind,title,origin,created_at,snippet(knowledge_fts,4,'⟦','⟧','…',32) snippet,bm25(knowledge_fts,0,0,0,5,1,2,0,0) rank FROM knowledge_fts WHERE ${where} ORDER BY rank,entity_id LIMIT ? OFFSET ?`).all(...parameters,limit,offset)
 return {results,total,offset,limit}
}
export function rebuild(uid:string,confirm:unknown){if(confirm!=='RECONSTRUIR')throw new AppError('Confirme RECONSTRUIR',400);db.transaction(()=>{db.prepare('DELETE FROM knowledge_fts WHERE user_id=?').run(uid);db.prepare("INSERT INTO knowledge_fts SELECT id,user_id,'note',title,plain_text,tags_json,'library',created_at FROM pages WHERE user_id=?").run(uid);db.prepare("INSERT INTO knowledge_fts SELECT id,user_id,kind,title,description||' '||extracted_text||' '||author||' '||url,tags_json,url,imported_at FROM knowledge_documents WHERE user_id=?").run(uid)})()}
