import { curriculumImportRoutes } from './modules/curriculum-import/routes.js'
import { dashboardRoutes } from './modules/dashboard/routes.js'
import { exerciseRoutes } from './modules/exercises/routes.js'
import { assessmentRoutes } from './modules/assessment/routes.js'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { serveStatic } from '@hono/node-server/serve-static'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { PROJECT_DIR, config } from './config.js'
import { localSecurity } from './http/local-security.js'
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
import { ensureFolderAutoSyncSchedule } from './modules/sync/folder-sync.js'
import { updateRoutes } from './modules/updates/routes.js'
import { pluginRoutes } from './modules/plugins/routes.js'
import { resourceRoutes } from './modules/resources/routes.js'
import { pluginRuntimeRoutes } from './modules/plugin-runtime/routes.js'
import { calendarRoutes } from './modules/calendar/routes.js'
import { financeRoutes } from './modules/finance/routes.js'
import { driveVaultRoutes } from './modules/drive-vault/routes.js'
import { diagnosticsRoutes } from './diagnostics/routes.js'
import { logError, logWarn } from './diagnostics/logger.js'

const compressMiddleware = compress()
const STREAM_PATHS = new Set(['/api/ai/chat', '/api/ai/models/pull'])

// Construir a aplicação não abre uma porta. Testes usam app.request().
export function createApp() {
  const app = new Hono<AppEnv>()
  app.use('*', async (c, next) => {
    const path = c.req.path
    if (
      STREAM_PATHS.has(path) ||
      path.startsWith('/api/uploads/') ||
      path.startsWith('/api/workspace/assets/')
    )
      return next()
    return compressMiddleware(c, next)
  })
  if (config.personalLocal) {
    app.use('*', localSecurity())
    app.route('/api', publicOfflineVaultRoutes())
    app.get('/api/health', c => c.json({ ok: true, app: 'LM Study Hub', version: APP_VERSION, vaultLocked: offlineVault.locked }))
    let profile: { id: string; username: string } | null = null
    let profileEpoch = -1
    const localProfile = () => {
      if (!profile || profileEpoch !== offlineVault.epoch) {
        profile = resolveLocalProfile(db, config.localOwnerId, (id) => {
          // Fresh installations start completely empty.
          db.prepare('INSERT OR IGNORE INTO curriculum_initialization(user_id) VALUES(?)').run(id)
        })
        ensureMirrorSchedule(profile!.id)
        ensureFolderAutoSyncSchedule(profile!.id)
        profileEpoch = offlineVault.epoch
      }
      return profile!
    }
    if (!offlineVault.locked) localProfile()
    app.use('/api/*', async (c, next) => {
      if (offlineVault.locked) return c.json({ error: 'Desbloqueie o cofre local.', vaultLocked: true }, 423)
      const profile = localProfile()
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
  app.route('/api', folderSyncRoutes())
  app.route('/api', updateRoutes())
  app.route('/api', pluginRoutes())
  app.route('/api', resourceRoutes())
  app.route('/api', pluginRuntimeRoutes())
  app.route('/api', calendarRoutes())
  app.route('/api', financeRoutes())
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
