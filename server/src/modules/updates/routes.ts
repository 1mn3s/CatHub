import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { APP_VERSION } from '../../version.js'
import {
  cancelUpdateInstall,
  checkForUpdates,
  detectRuntimePlatform,
  getUpdateInstallState,
  installDesktopUpdate,
  isDesktopRuntime,
  listRecentReleases,
  normalizeChannel,
  readUpdateConfig,
  saveUpdateConfig,
  startDesktopUpdateInstall,
  toPublicUpdateConfig
} from './service.js'

export function updateRoutes() {
  const route = new Hono<AppEnv>()

  route.get('/updates/config', (c) => {
    const platformHint = c.req.query('platform')
    return c.json({
      config: toPublicUpdateConfig(readUpdateConfig()),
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
        config: toPublicUpdateConfig(saved),
        currentVersion: APP_VERSION,
        platform: detectRuntimePlatform(),
        desktopRuntime: isDesktopRuntime()
      })
    }
  )

  route.get('/updates/check', async (c) => {
    const platformHint = c.req.query('platform')
    const currentVersion = c.req.query('currentVersion')
    const channelParam = c.req.query('channel')
    const result = await checkForUpdates({
      platformHint,
      currentVersion,
      channel: channelParam ? normalizeChannel(channelParam) : undefined
    })
    return c.json(result)
  })

  route.get('/updates/releases', async (c) => {
    const platformHint = c.req.query('platform')
    const limit = Number(c.req.query('limit') || 6)
    const releases = await listRecentReleases({ platformHint, limit })
    return c.json({ releases })
  })

  route.get('/updates/install/status', (c) => c.json(getUpdateInstallState()))

  route.post('/updates/install/cancel', (c) => c.json(cancelUpdateInstall()))

  route.post(
    '/updates/install',
    bodyLimit({ maxSize: 8000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) }),
    async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as {
        downloadUrl?: string
        assetName?: string
        checksumUrl?: string
        version?: string
        mode?: 'silent' | 'interactive'
        async?: boolean
      }
      const mode = body?.mode === 'interactive' ? 'interactive' : 'silent'
      if (body?.async) {
        const job = startDesktopUpdateInstall({
          downloadUrl: body?.downloadUrl,
          assetName: body?.assetName,
          checksumUrl: body?.checksumUrl,
          version: body?.version,
          mode
        })
        return c.json({ ok: true, job }, 202)
      }
      const res = await installDesktopUpdate({
        downloadUrl: body?.downloadUrl,
        assetName: body?.assetName,
        checksumUrl: body?.checksumUrl,
        version: body?.version,
        mode
      })
      return c.json(res)
    }
  )

  return route
}
