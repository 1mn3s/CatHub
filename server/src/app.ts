import { curriculumImportRoutes } from './modules/curriculum-import/routes.js'
import { dashboardRoutes } from './modules/dashboard/routes.js'
import { exerciseRoutes } from './modules/exercises/routes.js'
import { assessmentRoutes } from './modules/assessment/routes.js'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { serveStatic } from '@hono/node-server/serve-static'
import { timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { PROJECT_DIR, config } from './config.js'
import { localSecurity } from './http/local-security.js'
import { profileRoot, profileSelectionEpoch } from './modules/github-sync/accounts.js'
import { resolveLocalProfile } from './modules/auth/local-profile.js'
import { offlineVault } from './persistence/vault-crypto.js'
import { privateOfflineVaultRoutes, publicOfflineVaultRoutes } from './modules/auth/offline-vault.js'
import { db } from './persistence/connection.js'
import { AppError } from './http/errors.js'
import { APP_VERSION } from './version.js'
import type { AppEnv } from './http/types.js'
import { apiMiddleware, isUnlimitedLibraryWrite } from './http/middleware.js'
import { authRoutes } from './modules/auth/routes.js'
import { libraryRoutes } from './modules/library/routes.js'
import { galleryRoutes } from './modules/uploads/gallery.js'
import { uploadRoutes } from './modules/uploads/routes.js'
import { backupRoutes } from './modules/backup/routes.js'
import { ensureMirrorSchedule } from './modules/backup/mirror.js'
import { curriculumRoutes } from './modules/curriculum/routes.js'
import { aiRoutes } from './modules/ai/routes.js'
import { workspaceRoutes } from './modules/local-workspace/routes.js'
import { flashcardRoutes } from './modules/flashcards/routes.js'
import { knowledgeRoutes } from './modules/knowledge/routes.js'
import { notebookRoutes } from './modules/notebooks/routes.js'
import { syncRoutes } from './modules/sync/routes.js'
import { folderSyncRoutes } from './modules/sync/folder-routes.js'
import { githubSyncRoutes } from './modules/github-sync/routes.js'
import { githubSync } from './modules/github-sync/service.js'
import { ensureFolderAutoSyncSchedule } from './modules/sync/folder-sync.js'
import { legacySyncAllowed } from './modules/sync/provider.js'
import { updateRoutes } from './modules/updates/routes.js'
import { pluginRoutes } from './modules/plugins/routes.js'
import { resourceRoutes } from './modules/resources/routes.js'
import { pluginRuntimeRoutes } from './modules/plugin-runtime/routes.js'
import { calendarRoutes } from './modules/calendar/routes.js'
import { financeRoutes } from './modules/finance/routes.js'
import { driveVaultRoutes } from './modules/drive-vault/routes.js'
import { diagnosticsRoutes } from './diagnostics/routes.js'
import { logError, logInfo, logWarn } from './diagnostics/logger.js'

const compressMiddleware = compress()
const STREAM_PATHS = new Set(['/api/ai/chat', '/api/ai/models/pull'])

// Construir a aplicação não abre uma porta. Testes usam app.request().
export function createApp(options?: { onShutdown?: () => void }) {
  const app = new Hono<AppEnv>()
  const shutdownToken = process.env.CATHUB_SHUTDOWN_TOKEN || ''
  app.use('*', async (c, next) => {
    const path = c.req.path
    if (
      STREAM_PATHS.has(path) ||
      path.startsWith('/api/uploads/') ||
      path.startsWith('/api/workspace/assets/') ||
      path.startsWith('/api/plugin-runtime/audio/recordings/')
    )
      return next()
    return compressMiddleware(c, next)
  })
  app.use('/api/github-sync/*', async (c, next) => {
    await next()
    if (c.res.status < 400) return
    const payload = await c.res.clone().json().catch(() => ({ error: 'Não foi possível concluir a operação GitHub Sync.' })) as Record<string, unknown>
    if (typeof payload.code === 'string') return
    const codes: Record<number,string> = { 401: 'LOCAL_AUTH_REQUIRED', 403: 'ACCESS_DENIED', 404: 'NOT_FOUND', 413: 'LIMIT_EXCEEDED', 423: 'LOCKED', 429: 'RATE_LIMIT' }
    const headers = new Headers(c.res.headers); headers.delete('content-length'); headers.set('content-type', 'application/json; charset=utf-8')
    c.res = new Response(JSON.stringify({ ...payload, code: codes[c.res.status] || 'SYNC_ERROR' }), { status: c.res.status, headers })
  })
  if (config.personalLocal) {
    app.use('*', localSecurity())
    let activeWrites = 0
    type ShutdownFlushAck = {
      ok: boolean
      unsavedCount: number
      draftsPersisted: boolean
      reason?: string
      receivedAt: number
    }
    const shutdownFlushes = new Map<string, ShutdownFlushAck>()
    const verifyShutdownToken = (provided: string) => {
      if (!shutdownToken || !provided) return false
      const expectedBuf = Buffer.from(shutdownToken, 'utf8')
      const providedBuf = Buffer.from(provided, 'utf8')
      return expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf)
    }
    app.use('/api/*', async (c, next) => {
      const path = c.req.path
      const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)
      const trackWrite =
        isMutation &&
        !path.startsWith('/api/internal/') &&
        !path.startsWith('/api/diagnostics/')
      if (trackWrite) activeWrites += 1
      try {
        await next()
      } finally {
        if (trackWrite) activeWrites = Math.max(0, activeWrites - 1)
      }
    })
    if (shutdownToken) {
      app.post('/api/internal/flush-ack', async (c) => {
        const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
        const flushId = typeof body?.flushId === 'string' ? body.flushId.trim() : ''
        if (!/^[a-zA-Z0-9_-]{8,96}$/.test(flushId)) {
          return c.json({ error: 'flushId inválido' }, 400)
        }
        const ok = Boolean(body?.ok)
        const rawUnsaved = Number(body?.unsavedCount ?? 0)
        const unsavedCount = Number.isFinite(rawUnsaved) ? Math.max(0, Math.floor(rawUnsaved)) : 0
        const draftsPersisted = Boolean(body?.draftsPersisted)
        const reason = typeof body?.reason === 'string' ? body.reason.slice(0, 120) : undefined
        const now = Date.now()
        for (const [key, entry] of shutdownFlushes) {
          if (now - entry.receivedAt > 60_000) shutdownFlushes.delete(key)
        }
        if (shutdownFlushes.size >= 16) {
          const oldest = shutdownFlushes.keys().next().value
          if (oldest) shutdownFlushes.delete(oldest)
        }
        shutdownFlushes.set(flushId, {
          ok,
          unsavedCount,
          draftsPersisted,
          reason,
          receivedAt: now
        })
        logInfo('server.shutdown', 'Confirmação de persistência local recebida da interface', {
          flushId,
          ok,
          unsavedCount,
          draftsPersisted,
          reason,
          activeWrites,
          vaultLocked: offlineVault.locked
        })
        return c.json({ ok: true, activeWrites, vaultLocked: offlineVault.locked })
      })
      app.get('/api/internal/shutdown-status', (c) => {
        if (!verifyShutdownToken(c.req.header('x-cathub-shutdown-token') || '')) {
          return c.json({ error: 'Token inválido' }, 403)
        }
        const flushId = (c.req.query('flushId') || '').trim()
        const ack = flushId ? (shutdownFlushes.get(flushId) ?? null) : null
        return c.json({
          ok: true,
          ack,
          activeWrites,
          vaultLocked: offlineVault.locked
        })
      })
    }
    if (shutdownToken && options?.onShutdown) {
      app.post('/api/internal/shutdown', (c) => {
        if (!verifyShutdownToken(c.req.header('x-cathub-shutdown-token') || '')) {
          return c.json({ error: 'Token inválido' }, 403)
        }
        logInfo('server.shutdown', 'Solicitação de encerramento ordenado recebida do processo desktop', {
          activeWrites,
          vaultLocked: offlineVault.locked
        })
        setImmediate(() => options.onShutdown?.())
        return c.json({ ok: true, activeWrites })
      })
    }
    app.route('/api', publicOfflineVaultRoutes())
    app.get('/api/health', c => c.json({ ok: true, app: 'LM Study Hub', version: APP_VERSION, vaultLocked: offlineVault.locked }))
    let profile: { id: string; username: string } | null = null
    let profileEpoch = -1
    let selectionEpoch = -1
    const localProfile = () => {
      if (!profile || profileEpoch !== offlineVault.epoch || selectionEpoch !== profileSelectionEpoch) {
        profile = resolveLocalProfile(db, config.localOwnerId, (id) => {
          // Fresh installations start completely empty.
          db.prepare('INSERT OR IGNORE INTO curriculum_initialization(user_id) VALUES(?)').run(id)
        })
        ensureMirrorSchedule(profile!.id)
        ensureFolderAutoSyncSchedule(profile!.id)
        githubSync.schedule(profile!.id, true)
        profileEpoch = offlineVault.epoch
        selectionEpoch = profileSelectionEpoch
      }
      return profile!
    }
    if (!offlineVault.locked) localProfile()
    app.use('/api/*', async (c, next) => {
      if (offlineVault.locked) return c.json({ error: 'Desbloqueie o cofre local.', vaultLocked: true, ...(c.req.path.startsWith('/api/github-sync/') ? { code: 'LOCKED' } : {}) }, 423)
      const profile = localProfile()
      c.header('X-CatHub-Profile', profile.id)
      c.header('X-CatHub-Root-Profile', profileRoot(profile.id))
      const expectedProfile = c.req.header('X-CatHub-Profile')
      if (expectedProfile && expectedProfile !== profile.id) return c.json({error:'A conta mudou. Reabra o aplicativo.',code:'PROFILE_CHANGED'},409)
      c.set('userId', profile.id)
      c.set('username', profile.username)
      await next()
    })
  }
  if (!config.personalLocal) app.route('/api', publicOfflineVaultRoutes())
  app.onError((err, c) => {
    if (err instanceof AppError) {
      if (err.status >= 500) {
        logError('http.appError', `${c.req.method} ${c.req.path} -> ${err.status}: ${err.message}`, err)
      } else if (err.status >= 400 && c.req.path !== '/api/auth/me') {
        logWarn('http.appError', `${c.req.method} ${c.req.path} -> ${err.status}: ${err.message}`)
      }
      return c.json({ error: err.message, ...(err.details || {}) }, err.status)
    }
    logError('http.unhandled', `${c.req.method} ${c.req.path} -> 500: ${err.message}`, err)
    console.error('[api]', c.req.method, c.req.path, err)
    return c.json(
      {
        error:
          err.message.startsWith('Documento inválido') ||
          err.message.startsWith('Nota ultrapassa') ||
          err.message.startsWith('Tipo de conteúdo')
            ? err.message
            : 'Erro interno no servidor'
      },
      500
    )
  })
  app.use('/api/*', async (c, next) => {
    const start = Date.now()
    await next()
    const status = c.res.status
    if (status >= 500 || (status >= 400 && c.req.path !== '/api/auth/me' && !c.req.path.startsWith('/api/diagnostics/'))) {
      logWarn('http.response', `${c.req.method} ${c.req.path} -> ${status}`, {
        status,
        durationMs: Date.now() - start
      })
    }
  })
  const limitApiBody = bodyLimit({
      maxSize: 65 * 1024 * 1024,
      onError: (c) => c.json({ error: 'Requisição muito grande' }, 413)
    })
  app.use('/api/*', (c, next) =>
    isUnlimitedLibraryWrite(c.req.method, c.req.path) ? next() : limitApiBody(c, next)
  )
  app.use('/api/*', apiMiddleware)
  app.options('/api/health', (c) => {
    if (!config.personalLocal) {
      c.header('Access-Control-Allow-Origin', '*')
      c.header('Access-Control-Allow-Methods', 'GET, OPTIONS')
    }
    return c.body(null, 204)
  })
  app.get('/api/health', (c) => {
    if (!config.personalLocal) c.header('Access-Control-Allow-Origin', '*')
    return c.json({ ok: true, app: 'LM Study Hub', version: APP_VERSION })
  })
  app.route('/api', privateOfflineVaultRoutes())
  app.route('/api', authRoutes())
  app.route('/api', libraryRoutes())
  app.route('/api', uploadRoutes())
  app.route('/api', galleryRoutes())
  app.use('/api/backup/cloud/*', async c => c.json({ error: 'Sincronização em nuvem pausada. Use o servidor de notas pelo celular.', paused: true }, 409))
  app.route('/api', backupRoutes())
  app.route('/api', curriculumRoutes())
  app.route('/api', exerciseRoutes())
  app.route('/api', assessmentRoutes())
  app.route('/api', dashboardRoutes())
  app.route('/api', curriculumImportRoutes())
  app.route('/api', aiRoutes())
  app.route('/api', workspaceRoutes())
  app.route('/api', flashcardRoutes())
  app.route('/api', knowledgeRoutes())
  app.route('/api', notebookRoutes())
  app.route('/api', syncRoutes())
  app.route('/api', githubSyncRoutes())
  app.use('/api/folder-sync/*', async (c, next) => legacySyncAllowed(c.get('userId'), true) ? next() : c.json({ error: 'Sincronização por pasta pausada. Configure o GitHub Sync.', paused: true }, 409))
  app.route('/api', folderSyncRoutes())
  app.route('/api', updateRoutes())
  app.route('/api', pluginRoutes())
  app.route('/api', resourceRoutes())
  app.route('/api', pluginRuntimeRoutes())
  app.route('/api', calendarRoutes())
  app.route('/api', financeRoutes())
  app.use('/api/drive-vault/*', async (c, next) => {
    if (['/api/drive-vault/export-local', '/api/drive-vault/import-local'].includes(c.req.path)) return next()
    return c.json({ error: 'Integração com Google Drive pausada. Use o servidor de notas pelo celular.', paused: true }, 409)
  })
  app.route('/api', driveVaultRoutes())
  app.route('/api', diagnosticsRoutes())
  app.all('/api/*', (c) => c.json({ error: 'Rota não encontrada' }, 404))
  const webDist = join(PROJECT_DIR, 'web/dist')
  if (existsSync(webDist)) {
    const indexPath = join(webDist, 'index.html')
    const cachedIndexHtml = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : null
    app.use('/assets/*', async (c, next) => {
      await next()
      if (c.res.status === 200)
        c.header('Cache-Control', 'public, max-age=31536000, immutable')
    })
    app.use('/*', serveStatic({ root: webDist }))
    app.get('*', (c) => {
      c.header('Cache-Control', 'no-cache')
      return c.html(cachedIndexHtml ?? readFileSync(indexPath, 'utf8'))
    })
  }
  return app
}
