import type { MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import type { AppEnv } from './types.js'
import { config } from '../config.js'
import { getSession } from '../modules/auth/repository.js'
import { SESSION_COOKIE } from '../modules/auth/session.js'
import { allowedOrigin } from './origin.js'

const publicOrigin = config.publicOrigin
export const apiMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const maxRequest = c.req.path === '/api/knowledge/backup/import' ? 256 * 1024 * 1024 : 65 * 1024 * 1024
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'same-origin')
  // The global socket/Host/Origin guard has already run in PERSONAL_LOCAL.
  if (config.personalLocal) {
    if (Number(c.req.header('content-length') || 0) > maxRequest)
      return c.json({ error: 'Requisição muito grande' }, 413)
    return next()
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origin = c.req.header('origin')
    if (origin) {
      let allowed = false
      try {
        allowed = allowedOrigin(
          origin,
          publicOrigin,
          new URL(c.req.url).origin,
          process.env.NODE_ENV !== 'production',
          config.port
        )
      } catch {}
      if (!allowed)
        return c.json(
          { error: 'Origem não autorizada. Configure PUBLIC_ORIGIN para o endereço de acesso.' },
          403
        )
    }
    if (Number(c.req.header('content-length') || 0) > maxRequest)
      return c.json({ error: 'Requisição muito grande' }, 413)
  }
  if (
    ['/api/health', '/api/auth/status', '/api/auth/setup', '/api/auth/login'].includes(c.req.path)
  )
    return next()
  const token = getCookie(c, SESSION_COOKIE)
  const session = token ? getSession(token) : null
  if (!session) return c.json({ error: 'Entre para acessar seus estudos' }, 401)
  c.set('userId', session.id)
  c.set('username', session.username)
  return next()
}
