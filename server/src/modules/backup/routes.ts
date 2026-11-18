import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { exportBackup, importBackup } from './service.js'
import { bodyLimit } from 'hono/body-limit'

export function backupRoutes() {
  const routes = new Hono<AppEnv>()
  routes.get('/backup', (c) => {
    const payload = exportBackup(c.get('userId'))
    c.header('Content-Type', 'application/json; charset=utf-8')
    c.header(
      'Content-Disposition',
      `attachment; filename="lm-study-hub-backup-${new Date().toISOString().slice(0, 10)}.json"`
    )
    return c.body(JSON.stringify(payload, null, 2))
  })
  routes.post('/backup/import', bodyLimit({ maxSize: 60 * 1024 * 1024,
    onError: (c) => c.json({ error: 'Backup excede 60 MB' }, 413) }), async (c) => {
    if (Number(c.req.header('content-length') || 0) > 60 * 1024 * 1024)
      throw new AppError('Backup excede 60 MB', 413)
    const text = await c.req.text()
    if (Buffer.byteLength(text) > 60 * 1024 * 1024) throw new AppError('Backup excede 60 MB', 413)
    let input: unknown
    try {
      input = JSON.parse(text)
    } catch {
      throw new AppError('JSON inválido', 400)
    }
    return c.json(importBackup(c.get('userId'), input))
  })
  return routes
}
