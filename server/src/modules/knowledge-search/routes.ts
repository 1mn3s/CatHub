import {Hono} from 'hono'
import type {AppEnv} from '../../http/types.js'
import {search,rebuild} from './service.js'
export function searchRoutes(){const a=new Hono<AppEnv>();a.get('/knowledge/search',c=>c.json(search(c.get('userId'),c.req.query())));a.post('/knowledge/search/rebuild',async c=>{rebuild(c.get('userId'),(await c.req.json()).confirmation);return c.json({ok:true})});return a}
