import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import * as s from './service.js'
export function dashboardRoutes() {
  const r = new Hono<AppEnv>()
  r.use(
    '/dashboard/*',
    bodyLimit({
      maxSize: 16000,
      onError: (c) => c.json({ error: 'Corpo muito grande' }, 413)
    })
  )
  r.get('/dashboard/stats', (c) => c.json(s.stats(c.get('userId'), c.req.query('timezone'))))
  r.post('/dashboard/sessions', async (c) =>
    c.json(s.session(c.get('userId'), await c.req.json().catch(() => null)), 201)
  )
  r.put('/dashboard/goals', async (c) =>
    c.json(s.goal(c.get('userId'), await c.req.json().catch(() => null)))
  )
  r.post('/dashboard/records', async (c) =>
    c.json(s.record(c.get('userId'), await c.req.json().catch(() => null)), 201)
  )
  return r
}
