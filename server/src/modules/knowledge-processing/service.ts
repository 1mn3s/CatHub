import {createHash} from 'node:crypto'
import {Worker} from 'node:worker_threads'
import {mkdirSync,existsSync,readFileSync,writeFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {DATA_DIR} from '../../config.js'
import {AppError} from '../../http/errors.js'
import {db} from '../../persistence/connection.js'
import {filePath,readDocumentFile,requireDocument} from '../knowledge-ingest/service.js'
export const languageDir=(uid:string)=>join(DATA_DIR,'ocr-languages',createHash('sha256').update(uid).digest('hex'))
export const codes=['por','eng','jpn']
export function languages(uid:string){return codes.map(code=>({code,available:existsSync(join(languageDir(uid),code+'.traineddata')),size:existsSync(join(languageDir(uid),code+'.traineddata'))?statSync(join(languageDir(uid),code+'.traineddata')).size:null}))}
export async function installLanguage(uid:string,code:string,file:File,confirm:unknown){if(!codes.includes(code)||confirm!=='INSTALL'||file.size>64*1024*1024||file.size<1024)throw new AppError('Confirme instalacao de pacote .traineddata (1 KiB a 64 MiB)',400);const bytes=Buffer.from(await file.arrayBuffer());if(bytes.readInt32LE(0)<1||bytes.readInt32LE(0)>1024)throw new AppError('Cabecalho traineddata invalido',400);mkdirSync(languageDir(uid),{recursive:true});writeFileSync(join(languageDir(uid),code+'.traineddata'),bytes);return languages(uid)}
type Job={id:string;owner:string;progress:number;stage:string;state:'running'|'done'|'error'|'cancelled';error:string;worker?:Worker}
const jobs=new Map<string,Job>()
export function job(uid:string,id:string){requireDocument(uid,id,true);const j=jobs.get(id);if(!j||j.owner!==uid)return null;const {worker,...safe}=j;return safe}
export function cancel(uid:string,id:string){const j=jobs.get(id);if(!j||j.owner!==uid)throw new AppError('Processamento nao encontrado',404);if(j.state==='running'){j.state='cancelled';j.error='Cancelado pelo usuario';void j.worker?.terminate();db.prepare("UPDATE knowledge_documents SET status='cancelled',error=? WHERE id=? AND user_id=?").run(j.error,id,uid)}}
export function start(uid:string,id:string,b:Record<string,unknown>,options:{workerFactory?:(url:URL,options:import('node:worker_threads').WorkerOptions)=>Worker;timeoutMs?:number}={}){
 const d=requireDocument(uid,id);if(!['pdf','image'].includes(d.kind))throw new AppError('Documento nao requer PDF/OCR',400)
 if(b.confirm!==true||!['text','ocr'].includes(String(b.mode)))throw new AppError('Confirme o processamento local',400)
 if([...jobs.values()].some(j=>j.state==='running'))throw new AppError('Ha um processamento ativo. Aguarde ou cancele.',409)
 const mode=String(b.mode),language=String(b.language||'por'),languagePath=join(languageDir(uid),language+'.traineddata')
 if(mode==='ocr'&&(!codes.includes(language)||!existsSync(languagePath)))throw new AppError('Idioma indisponivel. Instale um pacote local; nenhum download foi feito.',409)
 if(d.kind==='image'&&mode!=='ocr')throw new AppError('Imagem requer OCR explicito',400)
 const f=readDocumentFile(uid,id)
 // Bound the number of completed job records retained in memory.
 if(jobs.size>=100)for(const [key,j] of jobs){if(j.state!=='running'){jobs.delete(key);break}}
 const j:Job={id,owner:uid,progress:0,stage:'Iniciando',state:'running',error:''};jobs.set(id,j)
 db.prepare("UPDATE knowledge_documents SET status='processing',error='' WHERE id=? AND user_id=?").run(id,uid)
 const worker=(options.workerFactory??((url,options)=>new Worker(url,options)))(new URL(import.meta.url.endsWith('.ts')?'./worker.ts':'./worker.js',import.meta.url),{workerData:{filePath:filePath(f.id),mime:f.mime,mode,language,languagePath},resourceLimits:{maxOldGenerationSizeMb:256,maxYoungGenerationSizeMb:32}});j.worker=worker
 const timer=setTimeout(()=>fail('Tempo limite de 120 segundos excedido'),options.timeoutMs??120000);timer.unref()
 function fail(message:string){if(j.state!=='running')return;j.state='error';j.error=message;void worker.terminate();db.prepare("UPDATE knowledge_documents SET status='error',error=? WHERE id=? AND user_id=?").run(message.slice(0,500),id,uid)}
 worker.on('message',m=>{if(j.state!=='running')return;if(m.error)fail(String(m.error));else if(m.done){clearTimeout(timer);try{requireDocument(uid,id);if(typeof m.text!=='string'||m.text.length>1000000)throw Error('Texto excede limite');j.state='done';j.progress=1;j.stage='Concluido';db.prepare('UPDATE knowledge_documents SET extracted_text=?,text_origin=?,status=?,error=?,updated_at=? WHERE id=? AND user_id=?').run(m.text,m.origin,m.text?'ready':'needs-ocr',m.text?'':'Sem texto: ofereca OCR local',new Date().toISOString(),id,uid)}catch{j.state='error';j.error='Documento removido durante processamento';}void worker.terminate()}else{j.progress=Math.max(j.progress,Math.min(.99,Number(m.progress)||0));j.stage=String(m.stage||'Processando').slice(0,100)}})
 worker.on('error',e=>fail(/memory|heap/i.test(e.message)?'Memoria insuficiente no worker':e.message));worker.on('exit',code=>{clearTimeout(timer);if(j.state==='running')fail(code?'Worker encerrado: memoria ou arquivo invalido':'Worker encerrou sem resultado')})
 return job(uid,id)
}
