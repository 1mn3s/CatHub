import {Hono} from 'hono'
import type {AppEnv} from '../../http/types.js'
import {getConnInfo} from '@hono/node-server/conninfo'
import {isLoopback} from '../../http/local-security.js'
import {config} from '../../config.js'
import {db} from '../../persistence/connection.js'
import {bodyLimit} from 'hono/body-limit'
import * as s from './service.js'
import {ingest,MAX_FILE} from '../knowledge-ingest/service.js'
import {listPages} from '../library/repository.js'
export function credentialRoutes(){const a=new Hono<AppEnv>();a.get('/knowledge/credentials',c=>c.json({credentials:s.credentials(c.get('userId'))}));a.post('/knowledge/credentials',async c=>c.json(s.issue(c.get('userId'),await c.req.json()),201));a.delete('/knowledge/credentials/:id',c=>{s.revoke(c.get('userId'),c.req.param('id'));return c.json({ok:true})});return a}
export function localIntegrationRequest(c:any){let peer:string|undefined;try{peer=getConnInfo(c).remote.address}catch{}const u=new URL(c.req.url);return isLoopback(peer)&&u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&Number(u.port||80)===config.port&&c.req.header('host')===u.host&&!['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto'].some(k=>c.req.header(k))}
export function captureRoutes(){const a=new Hono()
 a.use('*',async(c,next)=>{if(!localIntegrationRequest(c))return c.json({error:'Captura permitida somente em loopback'},403);const origin=c.req.header('origin')||c.req.header('x-cat-clipper');if(!origin||!/^chrome-extension:\/\/[a-p]{32}$/.test(origin))return c.json({error:'Origem da extensao necessaria'},403);const allowed=db.prepare('SELECT 1 FROM knowledge_credentials WHERE origin=? AND revoked_at IS NULL AND expires_at>?').get(origin,Date.now());if(!allowed)return c.json({error:'Extensao nao pareada'},403);c.header('Access-Control-Allow-Origin',origin);c.header('Vary','Origin');c.header('Cache-Control','no-store');c.header('X-Content-Type-Options','nosniff');if(c.req.method==='OPTIONS'){c.header('Access-Control-Allow-Methods','GET,POST,OPTIONS');c.header('Access-Control-Allow-Headers','Authorization,Content-Type,X-Cat-Clipper');return c.body(null,204)}await next()})
 a.use('*',bodyLimit({maxSize:MAX_FILE+1024*1024}))
 a.get('/destinations',c=>{const row=s.authorize(c.req.header('authorization')?.replace(/^Bearer /,''),'capture:write',c.req.header('origin')||c.req.header('x-cat-clipper'));s.audit(row,'capture.destinations');return c.json({pages:listPages(row.user_id).slice(0,1000).map(p=>({id:p.id,title:p.title}))})})
 a.post('/',async c=>{const row=s.authorize(c.req.header('authorization')?.replace(/^Bearer /,''),'capture:write',c.req.header('origin')||c.req.header('x-cat-clipper'));s.audit(row,'capture.save');if(c.req.header('content-type')?.startsWith('multipart/form-data')){const body=await c.req.parseBody();if(!(body.file instanceof File))return c.json({error:'Arquivo necessario'},400);return c.json(await ingest(row.user_id,JSON.parse(String(body.metadata||'{}')),body.file))}return c.json(await ingest(row.user_id,await c.req.json()))})
 return a
}
