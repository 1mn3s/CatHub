import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import type {AppEnv} from '../../http/types.js'
import {localIntegrationRequest} from '../knowledge-access/routes.js'
import {db} from '../../persistence/connection.js'
import {audit} from '../knowledge-access/service.js'
import * as s from './service.js'
export function mcpSettingsRoutes(){const a=new Hono<AppEnv>();a.get('/knowledge/mcp',c=>c.json({enabled:s.enabled(c.get('userId'))}));a.post('/knowledge/mcp',async c=>{const b=await c.req.json();return c.json(s.configure(c.get('userId'),b.confirm,b.enabled))});a.post('/knowledge/mcp/credentials',async c=>c.json(s.grant(c.get('userId'),await c.req.json()),201));a.get('/knowledge/mcp/audit',c=>c.json({events:db.prepare('SELECT credential_id,action,created_at FROM knowledge_access_audit WHERE user_id=? ORDER BY id DESC LIMIT 100').all(c.get('userId'))}));return a}
export function mcpRoutes(){const a=new Hono();a.use('*',bodyLimit({maxSize:64*1024}));a.all('/',async c=>{if(!localIntegrationRequest(c))return c.json({error:'MCP restrito a loopback'},403);if(c.req.header('origin')&&new URL(c.req.url).origin!==c.req.header('origin'))return c.json({error:'Origem MCP nao autorizada'},403);if(!db.prepare('SELECT 1 FROM knowledge_mcp_settings WHERE enabled=1').get())return c.json({error:'MCP desativado'},404);const row=s.access(c.req.header('authorization')?.replace(/^Bearer /,''));audit(row,'mcp.request');if(c.req.method!=='POST')return c.json({error:'Use Streamable HTTP POST'},405);const {handleMcp}=await import('./protocol.js');return handleMcp(c.req.raw,row)});return a}
