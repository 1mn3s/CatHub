import type { MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import type { AppEnv } from './types.js'
import { config, DATA_DIR } from '../config.js'
import { getSession } from '../modules/auth/repository.js'
import { isDynamicLocalLockEnabled } from '../modules/auth/local-lock.js'
import { SESSION_COOKIE } from '../modules/auth/session.js'
import { runWithFolderLockScope, sessionScopeKey } from '../modules/library/folder-lock.js'
import { allowedOrigin } from './origin.js'
import { collectTailscaleAllowedOrigins } from './tailscale.js'

const publicOrigin = config.publicOrigin
// Library attachments and CatAudio streams/imports are written directly to disk without JSON size caps.
export const isLibraryAssetUpload = (method: string, path: string) =>
  method === 'POST' &&
  (path === '/api/workspace/assets' ||
    path === '/api/plugin-runtime/audio/recordings/import' ||
    path === '/api/plugin-runtime/audio/models/import' ||
    /^\/api\/plugin-runtime\/audio\/recordings\/[^/]+\/chunk$/.test(path))

// Books, OCR documents, and synced notes must retain their complete text, regardless of length.
export const isUnlimitedLibraryWrite = (method: string, path: string) =>
  isLibraryAssetUpload(method, path) ||
  (method === 'POST' && ['/api/pages', '/api/pages/offline-import', '/api/knowledge/documents', '/api/sync/push'].includes(path)) ||
  (method === 'PATCH' && /^\/api\/pages\/[^/]+$/.test(path))

export const apiMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'same-origin')
  // The global socket/Host/Origin guard has already run in PERSONAL_LOCAL.
  if (config.personalLocal) {
    if (!isUnlimitedLibraryWrite(c.req.method, c.req.path) && Number(c.req.header('content-length') || 0) > 65 * 1024 * 1024)
      return c.json({ error: 'Requisição muito grande' }, 413)
    const lockRequired = config.localPasswordOnly || isDynamicLocalLockEnabled(c.get('userId'))
    const token = getCookie(c, SESSION_COOKIE)
    if (
      lockRequired &&
      ![
        '/api/health',
        '/api/auth/status',
        '/api/auth/login',
        '/api/drive-vault/oauth/callback'
      ].includes(c.req.path)
    ) {
      const session = token ? getSession(token) : null
      if (!session || session.id !== c.get('userId'))
        return c.json({ error: 'Desbloqueie sua biblioteca com a senha de acesso.' }, 401)
    }
    const scopeKey = token ? sessionScopeKey(token) : `local:${c.get('userId')}`
    return runWithFolderLockScope(scopeKey, () => next())
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origin = c.req.header('origin')
    if (origin) {
      let allowed = false
      try {
        const extraOrigins = collectTailscaleAllowedOrigins(
          DATA_DIR,
          config.port,
          config.tailscaleIp
        )
        allowed = allowedOrigin(
          origin,
          publicOrigin,
          new URL(c.req.url).origin,
          process.env.NODE_ENV !== 'production',
          config.port,
          extraOrigins
        )
      } catch {}
      if (!allowed)
        return c.json(
          {
            error:
              'Origem não autorizada. Configure PUBLIC_ORIGIN ou TAILSCALE_IP para o endereço de acesso.'
          },
          403
        )
    }
    if (!isUnlimitedLibraryWrite(c.req.method, c.req.path) && Number(c.req.header('content-length') || 0) > 65 * 1024 * 1024)
      return c.json({ error: 'Requisição muito grande' }, 413)
  }
  if (
    [
      '/api/health',
      '/api/auth/status',
      '/api/auth/setup',
      '/api/auth/login',
      '/api/sync/handshake',
      '/api/sync/pull',
      '/api/sync/push',
      '/api/drive-vault/oauth/callback'
    ].includes(c.req.path)
  )
    return next()
  const token = getCookie(c, SESSION_COOKIE)
  const session = token ? getSession(token) : null
  if (!session) return c.json({ error: 'Entre para acessar seus estudos' }, 401)
  c.set('userId', session.id)
  c.set('username', session.username)
  const scopeKey = token ? sessionScopeKey(token) : `local:${session.id}`
  return runWithFolderLockScope(scopeKey, () => next())
}
