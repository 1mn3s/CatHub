import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { history, manual, restoreRevision, trashList, recoverTrash, purge } from './service.js'
export function knowledgeRoutes() {
  const r = new Hono<AppEnv>()
  r.get('/pages/:id/revisions', (c) =>
    c.json({ revisions: history(c.get('userId'), c.req.param('id')) })
  )
  r.post('/pages/:id/revisions', async (c) => {
    const b = await c.req.json()
    return c.json({ id: manual(c.get('userId'), c.req.param('id'), b.expectedUpdatedAt) })
  })
  r.post('/pages/:id/revisions/:revision/restore', async (c) => {
    const b = await c.req.json()
    return c.json({
      page: restoreRevision(
        c.get('userId'),
        c.req.param('id'),
        c.req.param('revision'),
        b.expectedUpdatedAt
      )
    })
  })
  r.get('/trash', (c) => c.json({ pages: trashList(c.get('userId')) }))
  r.post('/trash/:id/restore', (c) => {
    recoverTrash(c.get('userId'), c.req.param('id'))
    return c.json({ ok: true })
  })
  r.delete('/trash/:id', async (c) => {
    const b = await c.req.json()
    purge(c.get('userId'), c.req.param('id'), b.confirmation)
    return c.json({ ok: true })
  })
  return r
}
