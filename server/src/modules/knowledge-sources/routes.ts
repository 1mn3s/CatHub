import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { preview } from './service.js'
export function sourcesRoutes() {
  const a = new Hono<AppEnv>()
  a.post('/knowledge/sources/preview', bodyLimit({ maxSize: 16000 }), async (c) =>
    c.json(preview(c.get('userId'), await c.req.json()))
  )
  return a
}
