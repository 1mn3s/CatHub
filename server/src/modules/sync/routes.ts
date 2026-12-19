import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { verifySyncToken } from './crypto.js'
import { legacySyncAllowed } from './provider.js'
import {
  getSyncStatus,
  handleServerHandshake,
  handleServerPull,
  handleServerPush,
  runClientSync,
  testRemoteConnection,
  updateSyncConfig,
  updateSyncNetwork
} from './service.js'

function requireSyncBearer(authHeader: string | undefined) {
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  const session = verifySyncToken(token)
  if (!session) throw new AppError('Token de sincronização inválido ou expirado.', 401)
  return session
}

export function syncRoutes() {
  const route = new Hono<AppEnv>()
  route.use('/sync/*', async (c, next) => {
    if (['/sync/now','/sync/handshake','/sync/pull','/sync/push','/sync/test'].some(path => c.req.path.endsWith(path)) && !legacySyncAllowed(c.get('userId'))) {
      return c.json({ error: 'Transporte legado desativado. Configure o GitHub Sync.', code: 'LEGACY_SYNC_DISABLED', paused: true }, 409)
    }
    await next()
  })

  // Local management endpoints (authenticated via normal user session)
  route.get('/sync/status', (c) => c.json(getSyncStatus(c.get('userId'))))

  route.put(
    '/sync/config',
    bodyLimit({ maxSize: 32000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) }),
    async (c) => {
      const body = await c.req.json().catch(() => ({}))
      return c.json(updateSyncConfig(c.get('userId'), body || {}))
    }
  )

  route.put(
    '/sync/network',
    bodyLimit({ maxSize: 8000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) }),
    async (c) => {
      const body = await c.req.json().catch(() => ({}))
      return c.json(updateSyncNetwork(c.get('userId'), body || {}))
    }
  )

  route.post(
    '/sync/test',
    bodyLimit({ maxSize: 32000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) }),
    async (c) => {
      const body = await c.req.json().catch(() => ({}))
      return c.json(await testRemoteConnection(c.get('userId'), body || {}))
    }
  )

  route.post('/sync/now', async (c) => c.json(await runClientSync(c.get('userId'))))

  // Remote Sync Server protocol endpoints (authenticated via Sync Password / Bearer Token)
  route.post(
    '/sync/handshake',
    bodyLimit({ maxSize: 16000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) }),
    async (c) => {
      const body = await c.req.json().catch(() => ({}))
      return c.json(handleServerHandshake(body || {}))
    }
  )

  route.post(
    '/sync/pull',
    bodyLimit({ maxSize: 2 * 1024 * 1024, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) }),
    async (c) => {
      const session = requireSyncBearer(c.req.header('authorization'))
      const body = await c.req.json().catch(() => ({}))
      return c.json(await handleServerPull(session.userId, session.mode, body || {}, session.vaultProtocol))
    }
  )

  route.post(
    '/sync/push',
    async (c) => {
      const session = requireSyncBearer(c.req.header('authorization'))
      const body = await c.req.json().catch(() => ({}))
      return c.json(await handleServerPush(session.userId, session.mode, body || {}, session.vaultProtocol))
    }
  )

  return route
}
