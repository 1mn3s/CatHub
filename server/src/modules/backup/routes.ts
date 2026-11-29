import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { exportBackupWithJson, importBackup } from './service.js'
import {
  detectCloudFolders,
  ensureMirrorSchedule,
  getMirrorConfig,
  runMirror,
  updateMirrorConfig
} from './mirror.js'

export function backupRoutes() {
  const routes = new Hono<AppEnv>()
  routes.get('/backup/mirror', (c) => {
    const uid = c.get('userId')
    ensureMirrorSchedule(uid)
    return c.json({
      config: getMirrorConfig(uid),
      suggestions: detectCloudFolders()
    })
  })
  routes.put('/backup/mirror', async (c) =>
    c.json({
      config: await updateMirrorConfig(c.get('userId'), await c.req.json().catch(() => null))
    })
  )
  routes.post('/backup/mirror/run', async (c) => c.json(await runMirror(c.get('userId'))))
  routes.get('/backup', (c) => {
    const { json } = exportBackupWithJson(c.get('userId'))
    c.header('Content-Type', 'application/json; charset=utf-8')
    c.header(
      'Content-Disposition',
      `attachment; filename="lm-study-hub-backup-${new Date().toISOString().slice(0, 10)}.json"`
    )
    return c.body(json)
  })
  routes.post('/backup/import', async (c) => {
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
