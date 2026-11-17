import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import * as s from './service.js'
export function exerciseRoutes() {
  const r = new Hono<AppEnv>()
  r.use(
    '/exercises/*',
    bodyLimit({ maxSize: 3000000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) })
  )
  r.get('/exercises', (c) =>
    c.json({ exercises: s.list(c.get('userId'), c.req.query('contextId')) })
  )
  r.get('/exercises/errors', (c) => c.json({ attempts: s.errors(c.get('userId')) }))
  r.post('/exercises', async (c) =>
    c.json({ exercise: s.save(c.get('userId'), await c.req.json().catch(() => null)) }, 201)
  )
  r.get('/exercises/:id', (c) =>
    c.json({ exercise: s.question(c.get('userId'), c.req.param('id')) })
  )
  r.put('/exercises/:id', async (c) =>
    c.json({
      exercise: s.save(c.get('userId'), await c.req.json().catch(() => null), c.req.param('id'))
    })
  )
  r.delete('/exercises/:id', (c) => c.json(s.archive(c.get('userId'), c.req.param('id'))))
  r.get('/exercises/:id/attempts', (c) =>
    c.json({ attempts: s.attempts(c.get('userId'), c.req.param('id')) })
  )
  r.post('/exercises/:id/attempts', async (c) =>
    c.json(
      {
        attempt: s.attempt(c.get('userId'), c.req.param('id'), await c.req.json().catch(() => null))
      },
      201
    )
  )
  r.post('/exercises/attempts/:id/corrections', async (c) =>
    c.json(s.correct(c.get('userId'), c.req.param('id'), await c.req.json().catch(() => null)), 201)
  )
  return r
}
