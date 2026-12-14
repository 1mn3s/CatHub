import tar from 'tar-stream'
import { Readable } from 'node:stream'
import { mkdirSync,writeFileSync,readFileSync,unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import { exportBackup,importBackup } from '../backup/service.js'
import * as r from './repository.js'
import * as s from './service.js'
export const MAX_BUNDLE=256*1024*1024
export function exportBundle(uid:string){
 const stats=r.documentStats(uid);if(stats.count>5000||stats.bytes>40*1024*1024)throw new AppError('Biblioteca excede manifesto; use backup completo do diretorio',413)
 const {docs,files,base}=r.db.transaction(()=>({docs:r.allDocuments(uid).map(d=>({...d,pageIds:r.links(d.id)})),files:r.db.prepare('SELECT * FROM knowledge_files WHERE user_id=?').all(uid) as r.FileRow[],base:exportBackup(uid,true)}))()
 if(docs.length>5000||files.length>500)throw new AppError('Use backup completo do diretorio de dados',413)
 let total=0
 for(const f of files){let b;try{b=readFileSync(s.filePath(f.id))}catch{throw new AppError('Arquivo ausente: backup interrompido',409)}if(b.length!==f.size||s.hash(b)!==f.sha256)throw new AppError('Arquivo corrompido: backup interrompido',409);total+=f.size}
 const manifest=JSON.stringify({format:'cat-knowledge-bundle',version:1,base,documents:docs,files})
 if(Buffer.byteLength(manifest)>64*1024*1024||total+Buffer.byteLength(manifest)>MAX_BUNDLE-2*1024*1024)throw new AppError('Pacote excede 256 MiB; use copia completa dos dados',413)
 const pack=tar.pack()
 void(async()=>{try{await entry('manifest.json',Buffer.from(manifest));for(const f of files)await entry(`files/${f.id}`,readFileSync(s.filePath(f.id)));pack.finalize()}catch(e){pack.destroy(e as Error)}})()
 function entry(name:string,bytes:Buffer){return new Promise<void>((resolve,reject)=>pack.entry({name,type:'file',size:bytes.length,mode:0o600},bytes,e=>e?reject(e):resolve()))}
 return Readable.toWeb(pack) as ReadableStream<Uint8Array>
}
export async function importBundle(uid:string,body:ReadableStream<Uint8Array>){
 const extract=tar.extract(),seen=new Set<string>(),staged=new Map<string,{id:string;bytes:number;sha:string;mime:string}>(),written:string[]=[]
 let manifest:any,total=0,failed=false
 extract.on('entry',(header,stream,next)=>{void(async()=>{try{
  if(header.type!=='file'||seen.has(header.name)||seen.size>501||!(header.name==='manifest.json'||/^files\/[a-f0-9-]{36}$/.test(header.name)))throw new AppError('Entrada invalida no pacote',400)
  seen.add(header.name);const max=header.name==='manifest.json'?64*1024*1024:s.MAX_FILE
  if(header.size!>max||header.size!<1)throw new AppError('Entrada excede limite',413)
  const chunks:Buffer[]=[];let size=0
  for await(const chunk of stream){size+=chunk.length;if(size>max)throw new AppError('Entrada excede limite',413);chunks.push(chunk)}
  const bytes=Buffer.concat(chunks)
  if(header.name==='manifest.json')manifest=JSON.parse(bytes.toString('utf8'))
  else{const mime=await s.verifyBytes(bytes),id=randomUUID();if(failed)throw new AppError('Importacao cancelada',400);mkdirSync(s.FILE_DIR,{recursive:true});writeFileSync(s.filePath(id),bytes,{flag:'wx'});written.push(id);staged.set(header.name.slice(6),{id,bytes:size,sha:s.hash(bytes),mime})}
  next()
 }catch(e){failed=true;extract.destroy(e as Error)}})()})
 try{
  const source=Readable.from((async function*(){for await(const bytes of body as any){total+=bytes.length;if(total>MAX_BUNDLE)throw new AppError('Pacote excede 256 MiB',413);yield bytes}})())
  const {pipeline}=await import('node:stream/promises');await pipeline(source,extract)
  if(manifest?.format!=='cat-knowledge-bundle'||manifest.version!==1||!Array.isArray(manifest.documents)||manifest.documents.length>5000||!Array.isArray(manifest.files)||manifest.files.length!==staged.size)throw new AppError('Manifesto invalido',400)
  const fileMap=new Map<string,string>(),docMap=new Map<string,string>()
  for(const f of manifest.files){const stage=staged.get(f.id);if(!stage||fileMap.has(f.id)||f.sha256!==stage.sha||f.mime!==stage.mime||f.size!==stage.bytes)throw new AppError('Integridade do manifesto invalida',400);fileMap.set(f.id,stage.id)}
  for(const d of manifest.documents){if(typeof d.id!=='string'||docMap.has(d.id)||!['article','selection','page','bookmark','quick-note','image','pdf','text'].includes(d.kind)||d.file_id&&!fileMap.has(d.file_id)||!Array.isArray(d.pageIds)||d.pageIds.length>100||!Array.isArray(JSON.parse(d.tags_json)))throw new AppError('Documento invalido no manifesto',400);s.text(d.title,200,true);s.text(d.description,2000);s.text(d.extracted_text,1000000);s.url(d.url);s.url(d.canonical_url);s.text(d.author,200);s.text(d.published_at,80);s.text(d.imported_at,80);s.text(d.updated_at,80);if(d.deleted_at!==null)s.text(d.deleted_at,80);if(!/^[a-f0-9]{64}$/.test(d.sha256))throw new AppError('Hash invalido',400);docMap.set(d.id,randomUUID())}
  const result=importBackup(uid,manifest.base,({pageIds})=>{
   for(const f of manifest.files){const stage=staged.get(f.id)!;r.db.prepare('INSERT INTO knowledge_files VALUES(?,?,?,?,?)').run(stage.id,uid,stage.sha,stage.mime,stage.bytes)}
   for(const d of manifest.documents){const id=docMap.get(d.id)!;r.db.prepare('INSERT INTO knowledge_documents(id,user_id,kind,title,description,url,canonical_url,author,published_at,imported_at,updated_at,tags_json,file_id,sha256,extracted_text,text_origin,status,error,deleted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,uid,d.kind,d.title,d.description,s.url(d.url),s.url(d.canonical_url),d.author,d.published_at,d.imported_at,d.updated_at,JSON.stringify(JSON.parse(d.tags_json).map((t:unknown)=>s.text(t,40)).slice(0,30)),d.file_id?fileMap.get(d.file_id):null,d.sha256,d.extracted_text,['capture','text-file','pdf','ocr'].includes(d.text_origin)?d.text_origin:'',d.extracted_text||d.kind==='bookmark'?'ready':'pending','',d.deleted_at)
    for(const pid of new Set<string>(d.pageIds)){const mapped=pageIds.get(pid);if(!mapped)throw new AppError('Vinculo invalido no pacote',400);r.db.prepare('INSERT INTO knowledge_links VALUES(?,?)').run(id,mapped)}
   }
  })
  return {...result,importedDocuments:docMap.size}
 }catch(e){failed=true;for(const id of written)try{unlinkSync(s.filePath(id))}catch{}if(e instanceof AppError)throw e;throw new AppError('Pacote invalido; nenhuma alteracao importada',400)}
}
