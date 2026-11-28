import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import * as service from './service.js'

export function knowledgeRoutes() {
  const routes = new Hono<AppEnv>()
  routes.use(
    '/knowledge/*',
    bodyLimit({
      maxSize: 1_500_000,
      onError: (c) => c.json({ error: 'Texto extraído excede o limite de 1,5 MB' }, 413)
    })
  )
  routes.get('/knowledge/documents', (c) =>
    c.json({
      documents: service.listKnowledgeDocuments(c.get('userId'), c.req.query('q'))
    })
  )
  routes.post('/knowledge/documents', async (c) =>
    c.json(
      {
        document: service.saveKnowledgeDocument(
          c.get('userId'),
          await c.req.json().catch(() => null)
        )
      },
      201
    )
  )
  routes.get('/knowledge/documents/:id', (c) =>
    c.json({ document: service.getKnowledgeDocument(c.req.param('id'), c.get('userId')) })
  )
  routes.delete('/knowledge/documents/:id', (c) =>
    c.json(service.removeKnowledgeDocument(c.req.param('id'), c.get('userId')))
  )
  return routes
}
