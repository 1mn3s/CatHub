import {randomBytes,randomUUID} from 'node:crypto'
import {db} from '../../persistence/connection.js'
import {AppError} from '../../http/errors.js'
import {tokenHash,authorize,audit} from '../knowledge-access/service.js'
import type {Credential} from '../knowledge-access/service.js'
import {getPage,listPages,parsePage} from '../library/repository.js'
import {requireDocument} from '../knowledge-ingest/service.js'
import {documents,publicDocument} from '../knowledge-ingest/repository.js'
import {search} from '../knowledge-search/service.js'
export function enabled(uid:string){return !!(db.prepare('SELECT enabled FROM knowledge_mcp_settings WHERE user_id=?').get(uid) as {enabled:number}|undefined)?.enabled}
export function configure(uid:string,confirm:unknown,value:unknown){if(confirm!==true||typeof value!=='boolean')throw new AppError('Confirme a configuracao MCP',400);db.prepare('INSERT INTO knowledge_mcp_settings VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled').run(uid,value?1:0);return {enabled:enabled(uid)}}
export function grant(uid:string,b:Record<string,unknown>){if(b.confirm!==true||!enabled(uid)||!Array.isArray(b.resources)||!b.resources.length||b.resources.length>100)throw new AppError('Ative MCP e confirme de 1 a 100 recursos selecionados',400);const ids:string[]=[];for(const resource of b.resources){if(typeof resource!=='string'||! /^(note|document):[a-f0-9-]{36}$/.test(resource))throw new AppError('Recurso invalido',400);const [kind,id]=resource.split(':');if(kind==='note'){if(!getPage(id,uid))throw new AppError('Pagina nao encontrada',404)}else requireDocument(uid,id);ids.push(resource)}const token=randomBytes(32).toString('base64url'),id=randomUUID(),expiresAt=Date.now()+24*3600000;db.prepare('INSERT INTO knowledge_credentials VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,uid,tokenHash(token),'MCP leitura selecionada','["mcp:read"]',JSON.stringify([...new Set(ids)]),'',expiresAt,null,new Date().toISOString());return {id,token,expiresAt}}
export function access(token:string|undefined){const row=authorize(token,'mcp:read');if(!enabled(row.user_id))throw new AppError('MCP desativado',404);return row}
export function call(row:Credential,name:string,b:Record<string,unknown>){
 accessTokenRow(row);audit(row,'mcp.'+name)
 const resources=JSON.parse(row.resources_json) as string[],uid=row.user_id,noteIds=resources.filter(r=>r.startsWith('note:')).map(r=>r.slice(5)),docIds=resources.filter(r=>r.startsWith('document:')).map(r=>r.slice(9))
 const offset=Number(b.offset??0),limit=Number(b.limit??30);if(!Number.isInteger(offset)||offset<0||offset>1000000||!Number.isInteger(limit)||limit<1||limit>30)throw new AppError('Paginacao invalida',400)
 const identifier=(kind:string)=>{if(typeof b.id!=='string'||!resources.includes(kind+':'+b.id))throw new AppError('Recurso fora do escopo',404);return b.id}
 if(name==='search_notes'||name==='search_documents'){const r=search(uid,{q:String(b.q||''),limit:String(limit),offset:String(offset),...(name==='search_notes'?{kind:'note'}:{})},name==='search_notes'?noteIds:docIds);return r}
 if(name==='list_notes'){const rows=listPages(uid).filter(p=>noteIds.includes(p.id));return {notes:rows.slice(offset,offset+limit).map(p=>({id:p.id,title:p.title,parentId:p.parent_id,updatedAt:p.updated_at})),total:rows.length,offset,limit}}
 if(name==='get_note'){const p=getPage(identifier('note'),uid);if(!p)throw new AppError('Pagina nao encontrada',404);const parsed=parsePage(p);return {id:p.id,title:p.title,tags:parsed.tags,text:p.plain_text.slice(offset,offset+8000),totalCharacters:p.plain_text.length,offset,updatedAt:p.updated_at}}
 if(name==='get_document'){const d=requireDocument(uid,identifier('document'));const {extracted_text,user_id,...meta}=d;return {...meta,tags:publicDocument(d).tags,textCharacters:extracted_text.length}}
 if(name==='get_document_extracted_text'){const d=requireDocument(uid,identifier('document'));return {id:d.id,title:d.title,text:d.extracted_text.slice(offset,offset+8000),totalCharacters:d.extracted_text.length,offset,textOrigin:d.text_origin,updatedAt:d.updated_at}}
 if(name==='list_tags'){const tags=new Set<string>();for(const p of listPages(uid).filter(p=>noteIds.includes(p.id)))for(const t of JSON.parse(p.tags_json))tags.add(t);for(const d of documents(uid).filter(d=>docIds.includes(d.id)))for(const t of JSON.parse(d.tags_json))tags.add(t);const sorted=[...tags].sort();return {tags:sorted.slice(offset,offset+limit),total:sorted.length,offset,limit}}
 throw new AppError('Ferramenta nao permitida; MCP somente leitura',400)
}
function accessTokenRow(row:Credential){const fresh=db.prepare('SELECT * FROM knowledge_credentials WHERE id=? AND user_id=?').get(row.id,row.user_id) as Credential|undefined;if(!fresh||fresh.revoked_at||fresh.expires_at<=Date.now()||!enabled(row.user_id))throw new AppError('Acesso revogado ou desativado',401)}
