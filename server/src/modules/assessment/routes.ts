import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { object } from '../curriculum/validation.js'
import { AppError } from '../../http/errors.js'
import * as s from './service.js'
export function assessmentRoutes() {
  const r = new Hono<AppEnv>()
  r.use(
    '/learning/*',
    bodyLimit({
      maxSize: 3000000,
      onError: (c) => c.json({ error: 'Corpo muito grande' }, 413)
    })
  )
  r.get('/learning/assessments', (c) => c.json({ assessments: s.templates(c.get('userId')) }))
  r.post('/learning/assessments', async (c) =>
    c.json(s.create(c.get('userId'), await c.req.json().catch(() => null)), 201)
  )
  r.post('/learning/assessments/:id/start', (c) =>
    c.json(s.start(c.get('userId'), c.req.param('id')), 201)
  )
  r.get('/learning/runs/:id', (c) => c.json(s.getRun(c.get('userId'), c.req.param('id'))))
  r.put('/learning/runs/:id/items/:item', async (c) => {
    const result = s.answer(
      c.get('userId'),
      c.req.param('id'),
      c.req.param('item'),
      await c.req.json().catch(() => null)
    )
    if ('expired' in result) {
      s.finish(c.get('userId'), c.req.param('id'))
      throw new AppError('Tempo esgotado', 409)
    }
    return c.json(result)
  })
  r.post('/learning/runs/:id/finish', (c) => c.json(s.finish(c.get('userId'), c.req.param('id'))))
  r.post('/learning/runs/:id/items/:item/grade', async (c) =>
    c.json(
      s.grade(
        c.get('userId'),
        c.req.param('id'),
        c.req.param('item'),
        await c.req.json().catch(() => null)
      )
    )
  )
  r.get('/learning/dashboard', (c) => c.json(s.dashboard(c.get('userId'))))
  r.put('/learning/settings', async (c) =>
    c.json(s.configure(c.get('userId'), await c.req.json().catch(() => null)))
  )
  r.post('/learning/reviews', async (c) => {
    const d = object(await c.req.json().catch(() => null))
    if (typeof d.topicId !== 'string') throw new AppError('Tópico inválido', 400)
    return c.json(s.schedule(c.get('userId'), d.topicId))
  })
  r.post('/learning/reviews/:id/complete', async (c) =>
    c.json(
      s.completeReview(c.get('userId'), c.req.param('id'), await c.req.json().catch(() => null))
    )
  )
  r.put('/learning/topics/:id/mastery', async (c) =>
    c.json(s.override(c.get('userId'), c.req.param('id'), await c.req.json().catch(() => null)))
  )
  return r
}
