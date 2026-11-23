import { randomUUID, createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { fileTypeFromBuffer } from 'file-type'
import sanitize from 'sanitize-html'
import { DATA_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { cleanTags } from '../../content.js'
import { getPage } from '../library/repository.js'
import * as r from './repository.js'
export const FILE_DIR=join(DATA_DIR,'knowledge-files')
export const MAX_FILE=20*1024*1024
export const hash=(b:Uint8Array|string)=>createHash('sha256').update(b).digest('hex')
export const filePath=(id:string)=>{if(!/^[a-f0-9-]{36}$/.test(id))throw new AppError('Invalid file ID',400);return join(FILE_DIR,id)}
export function text(v:unknown,max:number,required=false){if(typeof v!=='string'||v.length>max||v.includes('\0')||(required&&!v.trim()))throw new AppError('Invalid document metadata',400);return v.trim()}
export function url(v:unknown){if(!v)return '';let u:URL;try{u=new URL(text(v,2048))}catch{throw new AppError('URL invalida',400)}if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw new AppError('Use an http(s) URL without credentials',400);u.hash='';return u.href}
export async function verifyBytes(bytes:Buffer,claimed?:string){
 if(!bytes.length||bytes.length>MAX_FILE)throw new AppError('Arquivo vazio ou maior que 20 MiB',413)
 let detected;try{detected=await fileTypeFromBuffer(bytes)}catch{throw new AppError('Arquivo invalido',400)}
 const mime=detected?.mime
 if(mime&&['application/pdf','image/png','image/jpeg','image/webp','image/gif'].includes(mime)){
  if(claimed&&claimed!==mime&&claimed!=='application/octet-stream')throw new AppError('MIME nao corresponde ao conteudo',400)
  return mime
 }
 if(detected)throw new AppError('Tipo de arquivo nao permitido',400)
 let value;try{value=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{throw new AppError('Texto deve ser UTF-8',400)}
 if(value.includes('\0')||/[\x01-\x08\x0b\x0e-\x1f]/.test(value)||/^\s*(?:<!doctype|<html|<script|<svg)/i.test(value)||claimed&& !['text/plain','text/markdown','application/octet-stream'].includes(claimed))throw new AppError('Arquivo de texto invalido',400)
 return 'text/plain'
}
export function requireDocument(uid:string,id:string,includeTrash=false){const d=includeTrash?r.document(uid,id):r.visibleDocument(uid,id);if(!d)throw new AppError('Documento nao encontrado',404);return d}
export function readDocumentFile(uid:string,id:string){const d=requireDocument(uid,id);if(!d.file_id)throw new AppError('Documento sem arquivo',404);const f=r.file(uid,d.file_id);if(!f)throw new AppError('Arquivo nao encontrado',404);let bytes;try{bytes=readFileSync(filePath(f.id))}catch{throw new AppError('Arquivo ausente: restaure um backup',409)}if(bytes.length!==f.size||hash(bytes)!==f.sha256)throw new AppError('Falha de integridade do arquivo',409);return {bytes,...f}}
export function link(uid:string,id:string,pageIds:unknown){requireDocument(uid,id,true);if(!Array.isArray(pageIds)||pageIds.length>100||pageIds.some(p=>typeof p!=='string'||!getPage(p,uid)))throw new AppError('Destino invalido ou nao autorizado',400);r.db.transaction(()=>{r.db.prepare('DELETE FROM knowledge_links WHERE document_id=?').run(id);for(const pid of new Set(pageIds))r.db.prepare('INSERT INTO knowledge_links VALUES(?,?)').run(id,pid)})()}
export async function ingest(uid:string,input:unknown,upload?:File){
 const b=input as Record<string,unknown>;if(!b||typeof b!=='object'||Array.isArray(b))throw new AppError('Dados invalidos',400)
 const kinds=['article','selection','page','bookmark','quick-note','image','pdf','text'];let kind=text(b.kind,30,true);if(!kinds.includes(kind))throw new AppError('Tipo invalido',400)
 const title=text(b.title,200,true),description=text(b.description??'',2000),source=url(b.url),canonical=url(b.canonicalUrl),author=text(b.author??'',200),published=text(b.publishedAt??'',80),tags=cleanTags(b.tags)
 if(b.pageIds!==undefined&&(!Array.isArray(b.pageIds)||b.pageIds.length>100||b.pageIds.some(p=>typeof p!=='string'||!getPage(p,uid))))throw new AppError('Destino invalido',400)
 let bytes:Buffer|undefined,mime='',content='',fileRecord:r.FileRow|undefined
 if(upload){if(upload.size>MAX_FILE)throw new AppError('Limite de 20 MiB',413);bytes=Buffer.from(await upload.arrayBuffer());mime=await verifyBytes(bytes,upload.type);kind=mime==='application/pdf'?'pdf':mime.startsWith('image/')?'image':'text';if(kind==='text')content=bytes.toString('utf8')}
 else {if(['pdf','image','text'].includes(kind))throw new AppError('Selecione um arquivo',400);content=text(b.content??'',1000000);if(b.html!==undefined){const html=text(b.html,1000000);content=sanitize(html,{allowedTags:[],allowedAttributes:{}})}if(kind==='bookmark'&&!source)throw new AppError('Bookmark exige URL',400);if(kind!=='bookmark'&&!content)throw new AppError('Conteudo vazio',400)}
 if(content.length>1000000)throw new AppError('Texto excede um milhao de caracteres',413)
 const sha=hash(bytes??`${kind}\n${source}\n${content}`),existing=r.db.prepare('SELECT * FROM knowledge_documents WHERE user_id=? AND kind=? AND sha256=?').get(uid,kind,sha) as r.DocumentRow|undefined
 if(existing){if(existing.deleted_at)throw new AppError('Duplicata na lixeira: restaure antes de importar',409);if(b.pageIds){const old=r.links(existing.id);link(uid,existing.id,[...new Set([...old,...b.pageIds as string[]])])}return {document:r.publicDocument(existing),duplicate:true}}
 let staged=false
 try{
  if(bytes){fileRecord=r.db.prepare('SELECT * FROM knowledge_files WHERE user_id=? AND sha256=?').get(uid,sha) as r.FileRow|undefined;if(!fileRecord){fileRecord={id:randomUUID(),user_id:uid,sha256:sha,mime,size:bytes.length};mkdirSync(FILE_DIR,{recursive:true});writeFileSync(filePath(fileRecord.id),bytes,{flag:'wx'});staged=true}}
  const id=randomUUID(),date=new Date().toISOString()
  r.db.transaction(()=>{
   if(staged)r.db.prepare('INSERT INTO knowledge_files VALUES(?,?,?,?,?)').run(fileRecord!.id,uid,sha,mime,bytes!.length)
   r.db.prepare('INSERT INTO knowledge_documents(id,user_id,kind,title,description,url,canonical_url,author,published_at,imported_at,updated_at,tags_json,file_id,sha256,extracted_text,text_origin,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,uid,kind,title,description,source,canonical,author,published,date,date,JSON.stringify(tags),fileRecord?.id??null,sha,content,content?(upload?'text-file':'capture'):'',content||kind==='bookmark'?'ready':'pending')
   if(b.pageIds)link(uid,id,b.pageIds)
  }).immediate()
  return {document:r.publicDocument(r.document(uid,id)!),duplicate:false}
 }catch(e){if(staged&&fileRecord)try{unlinkSync(filePath(fileRecord.id))}catch{}throw e}
}
export function trashDocument(uid:string,id:string,restore=false){const d=requireDocument(uid,id,true);r.db.prepare('UPDATE knowledge_documents SET deleted_at=?,updated_at=? WHERE id=? AND user_id=?').run(restore?null:new Date().toISOString(),new Date().toISOString(),d.id,uid)}
export function purgeDocument(uid:string,id:string,confirmation:unknown){
 let fileId:string|null=null
 r.db.transaction(()=>{
  const d=requireDocument(uid,id,true)
  if(!d.deleted_at||confirmation!=='EXCLUIR')throw new AppError('Envie a lixeira e confirme EXCLUIR',400)
  if(r.links(id).length)throw new AppError('Documento referenciado por paginas; remova os vinculos antes',409)
  fileId=d.file_id
  r.db.prepare('DELETE FROM knowledge_documents WHERE id=? AND user_id=?').run(id,uid)
  if(fileId&&!r.db.prepare('SELECT 1 FROM knowledge_documents WHERE file_id=?').get(fileId))r.db.prepare('DELETE FROM knowledge_files WHERE id=? AND user_id=?').run(fileId,uid)
 }).immediate()
 if(fileId&&!r.file(uid,fileId))try{unlinkSync(filePath(fileId))}catch{}
}
