import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import * as service from './service.js'

export function calendarRoutes() {
  const routes = new Hono<AppEnv>()

  routes.get('/calendar/feeds', (c) => c.json({ feeds: service.listFeeds(c.get('userId')) }))

  routes.post('/calendar/feeds', async (c) => {
    const body = await c.req.json().catch(() => null)
    const userId = c.get('userId')
    const feed = service.createFeed(userId, body)
    const skipSync = Boolean(body && typeof body === 'object' && (body as Record<string, unknown>).skipSync)
    if (skipSync) {
      return c.json({ feed, imported: 0 }, 201)
    }
    const synced = await service.syncFeed(userId, feed.id)
    return c.json(synced, 201)
  })

  routes.patch('/calendar/feeds/:id', async (c) =>
    c.json({
      feed: service.updateFeed(
        c.get('userId'),
        c.req.param('id'),
        await c.req.json().catch(() => null)
      )
    })
  )

  routes.delete('/calendar/feeds/:id', (c) =>
    c.json(service.deleteFeed(c.get('userId'), c.req.param('id')))
  )

  routes.post('/calendar/feeds/:id/sync', async (c) =>
    c.json(await service.syncFeed(c.get('userId'), c.req.param('id')))
  )

  routes.post('/calendar/sync-all', async (c) =>
    c.json(await service.syncAllFeeds(c.get('userId')))
  )

  routes.get('/calendar/events', (c) =>
    c.json({
      events: service.listEvents(c.get('userId'), {
        from: c.req.query('from') || undefined,
        to: c.req.query('to') || undefined,
        feedId: c.req.query('feedId') || undefined,
        q: c.req.query('q') || undefined
      })
    })
  )

  return routes
}
