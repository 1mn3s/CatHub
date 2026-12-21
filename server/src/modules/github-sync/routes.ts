import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { config } from '../../config.js'
import { githubSync, type GitHubSyncService } from './service.js'
import { policyFor } from './repository.js'
import { fail, safeId, SyncError } from './types.js'

export function githubSyncRoutes(service: GitHubSyncService = githubSync) {
  const routes = new Hono<AppEnv>()
  routes.onError((error, c) => {
    if (error instanceof SyncError) return c.json({ error: error.message, code: error.code }, error.status)
    if (error instanceof AppError) return c.json({ error: error.message, code: 'SYNC_ERROR' }, error.status)
    return c.json({ error: 'Não foi possível concluir a operação GitHub Sync.', code: 'SYNC_ERROR' }, 502)
  })
  routes.use('/github-sync/*', async (_, next) => { if (!config.personalLocal) fail('LOCAL_ONLY', 'Use o GitHub Sync no aplicativo local.', 403); await next() })
  routes.use('/github-sync/*', bodyLimit({ maxSize: 32000, onError: c => c.json({ error: 'Corpo muito grande.', code: 'LIMIT_EXCEEDED' }, 413) }))
  const input = async (c: Context<AppEnv>) => {
    const body: unknown = await c.req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_BODY', 'Envie um objeto JSON válido.', 400)
    return body as Record<string, unknown>
  }
  const id = (c: Context<AppEnv>) => c.get('userId')
  const ok = { ok: true } as const
  routes.get('/github-sync/status', async c => c.json(await service.status(id(c))))
  routes.get('/github-sync/diagnostics', async c => c.json(await service.diagnostics(id(c))))
  routes.post('/github-sync/notes/:id/reprocess', c => { service.reprocess(id(c), c.req.param('id')); return c.json(ok) })
  routes.get('/github-sync/app', c => c.json(service.setup(id(c))))
  routes.put('/github-sync/app', async c => c.json(await service.configureApp(id(c),await input(c))))
  routes.delete('/github-sync/app', async c => c.json(await service.configureApp(id(c),null)))
  routes.post('/github-sync/app/reset', async c => c.json(await service.resetApp(id(c))))
  routes.get('/github-sync/profiles', c => c.json(service.profiles(id(c))))
  routes.post('/github-sync/profiles', async c => c.json(await service.changeProfile(id(c))))
  routes.post('/github-sync/profiles/select', async c => {
    const body = await input(c)
    if (typeof body.profileId !== 'string' || !body.profileId) fail('INVALID_PROFILE', 'Informe profileId.', 400)
    return c.json(await service.changeProfile(id(c),body.profileId as string))
  })
  routes.post('/github-sync/test-connection', async c => c.json(await service.testConnection(id(c),await input(c))))
  routes.post('/github-sync/auth/start', async c => c.json(await service.auth.start(id(c))))
  routes.get('/github-sync/auth/status', async c => c.json(await service.auth.status(id(c), c.req.query('sessionId') || '')))
  routes.post('/github-sync/auth/cancel', async c => { service.auth.cancel(id(c), String((await input(c)).sessionId || '')); return c.json(ok) })
  routes.get('/github-sync/repositories', async c => c.json(await service.repositories(id(c))))
  routes.post('/github-sync/repositories', () => service.createRepository())
  routes.post('/github-sync/connect', async c => { await service.connect(id(c), await input(c)); return c.json(ok) })
  routes.post('/github-sync/preview', async c => { const body = await input(c); return c.json(await service.preview(id(c), String(body.repository || ''), String(body.branch || 'main'))) })
  routes.put('/github-sync/config', async c => { service.configure(id(c), await input(c)); return c.json(ok) })
  routes.post('/github-sync/now', c => { service.start(id(c)); return c.json(ok) })
  routes.post('/github-sync/cancel', async c => { await service.cancel(id(c)); return c.json(ok) })
  routes.get('/github-sync/conflicts', c => c.json(service.conflicts(id(c))))
  routes.post('/github-sync/conflicts/:id/resolve', async c => { service.resolve(id(c), c.req.param('id'), (await input(c)).resolution); return c.json(ok) })
  routes.get('/github-sync/attachments/:id/policy', c => { if (!safeId.test(c.req.param('id'))) fail('INVALID_ATTACHMENT', 'Anexo inválido.', 400); return c.json({ policy: policyFor(id(c), c.req.param('id')) }) })
  routes.put('/github-sync/attachments/:id/policy', async c => { service.setPolicy(id(c), c.req.param('id'), (await input(c)).policy); return c.json(ok) })
  routes.post('/github-sync/disconnect', async c => { const body = await input(c); if (typeof body.removeCredentials !== 'boolean') fail('INVALID_BODY', 'Informe removeCredentials.', 400); await service.disconnect(id(c), body.removeCredentials as boolean); return c.json(ok) })
  return routes
}
