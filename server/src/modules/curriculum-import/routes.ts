import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { object } from '../curriculum/validation.js'
import * as s from './service.js'
export function curriculumImportRoutes() {
  const r = new Hono<AppEnv>()
  r.use(
    '/curriculum-import/*',
    bodyLimit({
      maxSize: 12 * 1024 * 1024,
      onError: (c) => c.json({ error: 'Arquivo muito grande' }, 413)
    })
  )
  r.get('/curriculum-import/sources', (c) => c.json({ sources: s.sources(c.get('userId')) }))
  r.post('/curriculum-import/preview', async (c) => {
    const d = object(await c.req.json().catch(() => null))
    return c.json(s.preview(c.get('userId'), d.sourceKey, d.csv))
  })
  r.post('/curriculum-import/commit', async (c) =>
    c.json(s.commit(c.get('userId'), await c.req.json().catch(() => null)))
  )
  r.get('/curriculum-import/export.json', (c) => {
    c.header('Content-Disposition', 'attachment; filename="curriculo.json"')
    return c.json(s.exportTree(c.get('userId')))
  })
  r.get('/curriculum-import/export.csv', (c) => {
    c.header('Content-Type', 'text/csv; charset=utf-8')
    c.header('Content-Disposition', 'attachment; filename="curriculo.csv"')
    return c.body(s.exportTreeCSV(c.get('userId')))
  })
  return r
}
