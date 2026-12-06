import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { config } from '../../config.js'
import { enableOfflineVault, lockOfflineVault, unlockOfflineVault } from '../../persistence/connection.js'
import { changeOfflineVaultPassword } from '../../persistence/database-store.js'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { clearUnlockedFolders } from '../library/folder-lock.js'
import { assertCoordinatedPasswordChange, assertVaultActivationPassword, enforceVaultSyncConfig } from '../sync/vault-policy.js'

export function publicOfflineVaultRoutes() {
  const routes = new Hono<AppEnv>()
  let attempts = 0, resetAt = 0
  routes.use('/local-vault/*', bodyLimit({ maxSize: 8192 }))
  routes.get('/local-vault/status', c => {
    c.header('Cache-Control', 'no-store')
    return c.json({ enabled: offlineVault.enabled, locked: offlineVault.locked, canConfigure: config.personalLocal, offline: true })
  })
  routes.get('/local-vault/browser-key', c => {
    if (!config.personalLocal) throw new AppError('Acesso local necessário.', 403)
    c.header('Cache-Control', 'no-store')
    return c.json({ key: offlineVault.browserKey() })
  })
  routes.post('/local-vault/unlock', async c => {
    if (!config.personalLocal) throw new AppError('O cofre local exige acesso neste computador.', 403)
    if (!offlineVault.locked) return c.json({ ok: true })
    if (resetAt <= Date.now()) { attempts = 0; resetAt = Date.now() + 15 * 60_000 }
    if (attempts >= 6) throw new AppError('Muitas tentativas. Aguarde 15 minutos.', 429)
    const body = await c.req.json().catch(() => null)
    const secret = typeof body?.secret === 'string' ? body.secret : ''
    try { unlockOfflineVault(secret, body?.recovery === true); attempts = 0 }
    catch (error) { if (error instanceof AppError && error.status === 401) attempts++; throw error }
    return c.json({ ok: true })
  })
  return routes
}
export function privateOfflineVaultRoutes() {
  const routes = new Hono<AppEnv>()
  routes.post('/local-vault/password', async c => {
    if (!config.personalLocal) throw new AppError('Acesso local necessário.', 403)
    const body = await c.req.json().catch(() => null)
    if (typeof body?.secret !== 'string' || typeof body?.password !== 'string') throw new AppError('Informe a senha atual ou chave de recuperação e a nova senha.', 400)
    assertCoordinatedPasswordChange(c.get('userId'), body.password)
    return c.json(changeOfflineVaultPassword(body.secret, body.password, body.recovery === true))
  })
  routes.post('/local-vault/enable', async c => {
    if (!config.personalLocal) throw new AppError('O cofre local exige acesso neste computador.', 403)
    const body = await c.req.json().catch(() => null)
    if (typeof body?.password !== 'string') throw new AppError('Informe a senha mestra.', 400)
    assertVaultActivationPassword(c.get('userId'), body.password)
    const result = enableOfflineVault(body.password)
    enforceVaultSyncConfig(c.get('userId'))
    return c.json({ ok: true, ...result })
  })
  routes.post('/local-vault/lock', c => {
    clearUnlockedFolders()
    lockOfflineVault()
    return c.json({ ok: true })
  })
  return routes
}
