import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import * as service from './service.js'

export function flashcardRoutes() {
  const routes = new Hono<AppEnv>()
  routes.get('/flashcards/stats', (c) => c.json(service.flashcardStats(c.get('userId'))))
  routes.get('/flashcards', (c) =>
    c.json({
      cards: service.listFlashcards(c.get('userId'), {
        deck: c.req.query('deck') || undefined,
        pageId: c.req.query('pageId') || undefined,
        dueOnly: c.req.query('dueOnly') === 'true',
        q: c.req.query('q') || undefined
      })
    })
  )
  routes.post('/flashcards', async (c) =>
    c.json(
      { card: service.createFlashcard(c.get('userId'), await c.req.json().catch(() => null)) },
      201
    )
  )
  routes.post('/flashcards/batch', async (c) =>
    c.json(
      service.createFlashcardsBatch(c.get('userId'), await c.req.json().catch(() => null)),
      201
    )
  )
  routes.patch('/flashcards/:id', async (c) =>
    c.json({
      card: service.updateFlashcard(
        c.req.param('id'),
        c.get('userId'),
        await c.req.json().catch(() => null)
      )
    })
  )
  routes.post('/flashcards/:id/review', async (c) =>
    c.json(
      service.reviewFlashcard(
        c.req.param('id'),
        c.get('userId'),
        await c.req.json().catch(() => null)
      )
    )
  )
  routes.delete('/flashcards/:id', (c) =>
    c.json(service.deleteFlashcard(c.req.param('id'), c.get('userId')))
  )
  return routes
}
