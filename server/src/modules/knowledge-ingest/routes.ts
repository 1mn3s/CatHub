import { exportBundle,importBundle } from './backup.js'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import * as s from './service.js'
import * as r from './repository.js'
export function ingestRoutes(){const a=new Hono<AppEnv>()
 a.use('/knowledge/documents/*',bodyLimit({maxSize:s.MAX_FILE+1024*1024}))
 a.use('/knowledge/documents',bodyLimit({maxSize:s.MAX_FILE+1024*1024}))
 a.get('/knowledge/documents',c=>{const rows=r.documents(c.get('userId'),c.req.query('trash')==='true');const offset=Math.max(0,Math.min(100000,Number(c.req.query('offset'))||0)),limit=Math.max(1,Math.min(100,Number(c.req.query('limit'))||30));return c.json({documents:rows.slice(offset,offset+limit).map(({extracted_text,...d})=>({...r.publicDocument({...d,extracted_text:''}),preview:extracted_text.slice(0,250)})),total:rows.length,offset,limit})})
 a.post('/knowledge/documents',async c=>{if(c.req.header('content-type')?.startsWith('multipart/form-data')){const b=await c.req.parseBody();const metadata=JSON.parse(String(b.metadata||'{}'));if(!(b.file instanceof File))return c.json({error:'Selecione arquivo'},400);return c.json(await s.ingest(c.get('userId'),metadata,b.file),201)}return c.json(await s.ingest(c.get('userId'),await c.req.json()),201)})
 a.get('/knowledge/documents/:id',c=>c.json({document:r.publicDocument(s.requireDocument(c.get('userId'),c.req.param('id')))}))
 a.get('/knowledge/documents/:id/file',c=>{const f=s.readDocumentFile(c.get('userId'),c.req.param('id'));c.header('Content-Type',f.mime);c.header('Content-Disposition',`attachment; filename="document-${f.id}"`);return c.body(new Uint8Array(f.bytes))})
 a.put('/knowledge/documents/:id/links',async c=>{s.link(c.get('userId'),c.req.param('id'),(await c.req.json()).pageIds);return c.json({ok:true})})
 a.delete('/knowledge/documents/:id',c=>{s.trashDocument(c.get('userId'),c.req.param('id'));return c.json({ok:true})})
 a.post('/knowledge/documents/:id/restore',c=>{s.trashDocument(c.get('userId'),c.req.param('id'),true);return c.json({ok:true})})
 a.post('/knowledge/documents/:id/purge',async c=>{s.purgeDocument(c.get('userId'),c.req.param('id'),(await c.req.json()).confirmation);return c.json({ok:true})})
 a.get('/knowledge/backup',c=>new Response(exportBundle(c.get('userId')),{headers:{'Content-Type':'application/x-tar','Content-Disposition':'attachment; filename=cat-knowledge.tar','Cache-Control':'no-store'}}))
 a.post('/knowledge/backup/import',async c=>{if(!c.req.raw.body)return c.json({error:'Pacote vazio'},400);return c.json(await importBundle(c.get('userId'),c.req.raw.body))})
 return a
}
