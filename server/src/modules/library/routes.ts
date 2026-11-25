import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { parsePage } from './repository.js'
import {
  addPage,
  batchPages,
  editPage,
  removePage,
  requirePage,
  searchPages,
  libraryTags,
  libraryStats
} from './service.js'
import { toMarkdown } from '../../content.js'

export function libraryRoutes() {
  const routes = new Hono<AppEnv>()
  routes.get('/pages', (c) =>
    c.json({ pages: searchPages(c.get('userId'), c.req.query('search'), c.req.query('tag')) })
  )
  routes.post('/pages/batch', async (c) =>
    c.json(batchPages(c.get('userId'), await c.req.json().catch(() => null)))
  )
  routes.get('/pages/:id', (c) =>
    c.json({ page: parsePage(requirePage(c.req.param('id'), c.get('userId'))) })
  )
  routes.post('/pages', async (c) =>
    c.json({ page: addPage(c.get('userId'), await c.req.json().catch(() => null)) }, 201)
  )
  routes.patch('/pages/:id', async (c) =>
    c.json({
      page: editPage(c.req.param('id'), c.get('userId'), await c.req.json().catch(() => null))
    })
  )
  routes.delete('/pages/:id', (c) => {
    removePage(c.req.param('id'), c.get('userId'))
    return c.json({ ok: true })
  })
  routes.get('/tags', (c) => c.json({ tags: libraryTags(c.get('userId')) }))
  routes.get('/stats', (c) => c.json(libraryStats(c.get('userId'))))
  routes.get('/pages/:id/markdown', (c) => {
    const p = requirePage(c.req.param('id'), c.get('userId'))
    const title = p.title.replace(/[\\/*?:"<>|\r\n]/g, '-').slice(0, 75)
    c.header('Content-Type', 'text/markdown; charset=utf-8')
    c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(title)}.md`)
    return c.body(`# ${p.title}\n\n${toMarkdown(JSON.parse(p.content_json))}`)
  })
  return routes
}
