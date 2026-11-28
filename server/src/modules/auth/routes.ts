import { Hono } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import type { AppEnv } from '../../http/types.js'
import { config } from '../../config.js'
import { getSession, hasLoginableAccount, deleteSession } from './repository.js'
import { createLoginService, createLocalUnlockService, setupAccount } from './service.js'
import { SESSION_COOKIE } from './session.js'

export function authRoutes() {
  const routes = new Hono<AppEnv>()
  const login = createLoginService()
  const unlock = config.localPasswordOnly ? createLocalUnlockService() : null
  routes.use('/auth/*', async (c, next) => {
    if (
      config.personalLocal &&
      c.req.path !== '/api/auth/status' &&
      !(config.localPasswordOnly && ['/api/auth/login', '/api/auth/logout'].includes(c.req.path))
    )
      return c.json({ error: 'Autenticação por sessão desativada em PERSONAL_LOCAL.' }, 409)
    await next()
  })
  function authCookie(c: Parameters<typeof setCookie>[0], token: string) {
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: 'Strict',
      path: '/',
      maxAge: 14 * 24 * 3600
    })
  }
  routes.get('/auth/status', (c) => {
    if (config.localPasswordOnly) {
      const token = getCookie(c, SESSION_COOKIE)
      const session = token ? getSession(token) : null
      return c.json({
        mode: 'PERSONAL_PASSWORD',
        setupNeeded: false,
        user:
          session?.id === c.get('userId') ? { id: session.id, username: session.username } : null
      })
    }
    if (config.personalLocal)
      return c.json({
        mode: 'PERSONAL_LOCAL',
        setupNeeded: false,
        user: { id: c.get('userId'), username: c.get('username') }
      })
    const token = getCookie(c, SESSION_COOKIE),
      session = token ? getSession(token) : null
    return c.json({
      setupNeeded: !hasLoginableAccount(),
      user: session ? { id: session.id, username: session.username } : null
    })
  })
  routes.post('/auth/setup', async (c) => {
    const result = await setupAccount(await c.req.json().catch(() => null))
    authCookie(c, result.token)
    return c.json({ user: result.user }, 201)
  })
  routes.post('/auth/login', async (c) => {
    const input = await c.req.json().catch(() => null)
    const result = unlock
      ? await unlock(input, { id: c.get('userId'), username: c.get('username') })
      : await login(input)
    authCookie(c, result.token)
    return c.json({ user: result.user })
  })
  routes.post('/auth/logout', (c) => {
    const token = getCookie(c, SESSION_COOKIE)
    if (token) deleteSession(token)
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: config.cookieSecure })
    return c.json({ ok: true })
  })
  routes.get('/me', (c) => c.json({ user: { id: c.get('userId'), username: c.get('username') } }))
  return routes
}
