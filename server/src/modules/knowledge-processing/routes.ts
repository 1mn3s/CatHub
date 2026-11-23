import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import type {AppEnv} from '../../http/types.js'
import * as s from './service.js'
export function processingRoutes(){const a=new Hono<AppEnv>();a.get('/knowledge/processing/languages',c=>c.json({languages:s.languages(c.get('userId'))}));a.post('/knowledge/processing/languages/:code',bodyLimit({maxSize:65*1024*1024}),async c=>{const b=await c.req.parseBody();if(!(b.file instanceof File))return c.json({error:'Pacote local necessario'},400);return c.json({languages:await s.installLanguage(c.get('userId'),c.req.param('code'),b.file,b.confirmation)})});a.post('/knowledge/documents/:id/process',async c=>c.json({job:s.start(c.get('userId'),c.req.param('id'),await c.req.json())},202));a.get('/knowledge/documents/:id/process',c=>c.json({job:s.job(c.get('userId'),c.req.param('id'))}));a.delete('/knowledge/documents/:id/process',c=>{s.cancel(c.get('userId'),c.req.param('id'));return c.json({ok:true})});return a}
