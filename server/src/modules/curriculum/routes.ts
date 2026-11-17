import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { object } from './validation.js'
import * as service from './service.js'

export function curriculumRoutes() {
  const routes = new Hono<AppEnv>()
  routes.use(
    '/curriculum/*',
    bodyLimit({
      maxSize: 1024 * 1024,
      onError: (c) => c.json({ error: 'Requisição excede 1 MB' }, 413)
    })
  )
  routes.get('/curriculum/items', (c) => c.json(service.listItems(c.get('userId'), c.req.query())))
  routes.post('/curriculum/items', async (c) =>
    c.json({ item: service.createItem(c.get('userId'), await c.req.json().catch(() => null)) }, 201)
  )
  routes.get('/curriculum/items/:id', (c) =>
    c.json({ item: service.detail(c.get('userId'), c.req.param('id')) })
  )
  routes.patch('/curriculum/items/:id', async (c) =>
    c.json({
      item: service.editItem(
        c.get('userId'),
        c.req.param('id'),
        await c.req.json().catch(() => null)
      )
    })
  )
  routes.post('/curriculum/items/:id/move', async (c) =>
    c.json({
      item: service.moveItem(
        c.get('userId'),
        c.req.param('id'),
        await c.req.json().catch(() => null)
      )
    })
  )
  routes.post('/curriculum/items/:id/duplicate', async (c) =>
    c.json(
      {
        item: service.duplicateItem(
          c.get('userId'),
          c.req.param('id'),
          await c.req.json().catch(() => null)
        )
      },
      201
    )
  )
  routes.delete('/curriculum/items/:id', (c) => {
    service.removeItem(c.get('userId'), c.req.param('id'), c.req.query('subtree') === 'true')
    return c.json({ ok: true })
  })
  routes.post('/curriculum/items/:id/notes', async (c) => {
    const data = object(await c.req.json().catch(() => null))
    if (typeof data.pageId !== 'string' || Object.keys(data).some((key) => key !== 'pageId'))
      throw new AppError('Nota inválida', 400)
    return c.json({ item: service.linkLessonNote(c.get('userId'), c.req.param('id'), data.pageId) })
  })
  routes.delete('/curriculum/items/:id/notes/:pageId', (c) =>
    c.json({
      item: service.linkLessonNote(c.get('userId'), c.req.param('id'), c.req.param('pageId'), true)
    })
  )
  return routes
}
