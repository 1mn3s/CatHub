import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { APP_VERSION } from '../../version.js'
import {
  checkForUpdates,
  detectRuntimePlatform,
  installDesktopUpdate,
  isDesktopRuntime,
  readUpdateConfig,
  saveUpdateConfig
} from './service.js'

export function updateRoutes() {
  const route = new Hono<AppEnv>()

  route.get('/updates/config', (c) => {
    const platformHint = c.req.query('platform')
    return c.json({
      config: readUpdateConfig(),
      currentVersion: APP_VERSION,
      platform: detectRuntimePlatform(platformHint),
      desktopRuntime: isDesktopRuntime()
    })
  })

  route.put(
    '/updates/config',
    bodyLimit({ maxSize: 8000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) }),
    async (c) => {
      const body = await c.req.json().catch(() => ({}))
      const saved = saveUpdateConfig(body || {})
      return c.json({
        config: saved,
        currentVersion: APP_VERSION,
        platform: detectRuntimePlatform(),
        desktopRuntime: isDesktopRuntime()
      })
    }
  )

  route.get('/updates/check', async (c) => {
    const platformHint = c.req.query('platform')
    const currentVersion = c.req.query('currentVersion')
    const result = await checkForUpdates({
      platformHint,
      currentVersion
    })
    return c.json(result)
  })

  route.post(
    '/updates/install',
    bodyLimit({ maxSize: 8000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) }),
    async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as {
        downloadUrl?: string
        mode?: 'silent' | 'interactive'
      }
      const res = await installDesktopUpdate({
        downloadUrl: body?.downloadUrl,
        mode: body?.mode === 'interactive' ? 'interactive' : 'silent'
      })
      return c.json(res)
    }
  )

  return route
}
