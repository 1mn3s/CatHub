import { Hono } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import type { AppEnv } from '../../http/types.js'
import { config } from '../../config.js'
import { getSession, hasLoginableAccount, deleteSession } from './repository.js'
import { createLoginService, createLocalUnlockService, setupAccount } from './service.js'
import {
  configureLocalLock,
  createDynamicLocalUnlockService,
  getLocalLockStatus,
  isDynamicLocalLockEnabled
} from './local-lock.js'
import { SESSION_COOKIE } from './session.js'
import { clearUnlockedFolders, sessionScopeKey } from '../library/folder-lock.js'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { lockOfflineVault } from '../../persistence/connection.js'

export function authRoutes() {
  const routes = new Hono<AppEnv>()
  const login = createLoginService()
  const unlock = config.localPasswordOnly ? createLocalUnlockService() : null
  const dynamicUnlock = createDynamicLocalUnlockService()
  routes.use('/auth/*', async (c, next) => {
    const dynamicLock = config.personalLocal && isDynamicLocalLockEnabled(c.get('userId'))
    const localPasswordActive = config.localPasswordOnly || dynamicLock
    if (
      config.personalLocal &&
      c.req.path !== '/api/auth/status' &&
      c.req.path !== '/api/auth/lock' &&
      !(localPasswordActive && ['/api/auth/login', '/api/auth/logout'].includes(c.req.path))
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
    const dynamicLock = config.personalLocal && isDynamicLocalLockEnabled(c.get('userId'))
    if (config.localPasswordOnly || dynamicLock) {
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
  routes.get('/auth/lock', (c) => {
    if (!config.personalLocal) {
      return c.json({ enabled: false, source: 'account', canConfigure: false, updatedAt: null })
    }
    return c.json(getLocalLockStatus(c.get('userId'), config.localPasswordOnly))
  })
  routes.put('/auth/lock', async (c) => {
    if (!config.personalLocal || config.localPasswordOnly) {
      return c.json(
        { error: 'A trava local opcional só pode ser alterada no modo PERSONAL_LOCAL.' },
        409
      )
    }
    const prevToken = getCookie(c, SESSION_COOKIE)
    clearUnlockedFolders(prevToken ? sessionScopeKey(prevToken) : `local:${c.get('userId')}`)
    const result = await configureLocalLock(c.get('userId'), await c.req.json().catch(() => null))
    if (result.token) {
      authCookie(c, result.token)
    } else {
      deleteCookie(c, SESSION_COOKIE, { path: '/', secure: config.cookieSecure })
    }
    return c.json({
      ok: true,
      enabled: result.enabled,
      mode: result.enabled ? 'PERSONAL_PASSWORD' : 'PERSONAL_LOCAL',
      updatedAt: result.updatedAt
    })
  })
  routes.post('/auth/setup', async (c) => {
    const result = await setupAccount(await c.req.json().catch(() => null))
    authCookie(c, result.token)
    return c.json({ user: result.user }, 201)
  })
  routes.post('/auth/login', async (c) => {
    const input = await c.req.json().catch(() => null)
    const userObj = { id: c.get('userId'), username: c.get('username') }
    const result = unlock
      ? await unlock(input, userObj)
      : config.personalLocal
        ? await dynamicUnlock(input, userObj)
        : await login(input)
    authCookie(c, result.token)
    return c.json({ user: result.user })
  })
  routes.post('/auth/logout', (c) => {
    const token = getCookie(c, SESSION_COOKIE)
    if (token) {
      clearUnlockedFolders(sessionScopeKey(token))
      deleteSession(token)
    } else if (c.get('userId')) {
      clearUnlockedFolders(`local:${c.get('userId')}`)
    }
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: config.cookieSecure })
    if (offlineVault.enabled) lockOfflineVault()
    return c.json({ ok: true })
  })
  routes.get('/me', (c) => c.json({ user: { id: c.get('userId'), username: c.get('username') } }))
  return routes
}
