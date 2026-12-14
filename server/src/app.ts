import { sourcesRoutes } from './modules/knowledge-sources/routes.js'
import { mcpRoutes,mcpSettingsRoutes } from './modules/knowledge-mcp/routes.js'
import { searchRoutes } from './modules/knowledge-search/routes.js'
import { processingRoutes } from './modules/knowledge-processing/routes.js'
import { credentialRoutes,captureRoutes } from './modules/knowledge-access/routes.js'
import { knowledgeRoutes } from './modules/knowledge/routes.js'
import { ingestRoutes } from './modules/knowledge-ingest/routes.js'
import { curriculumImportRoutes } from './modules/curriculum-import/routes.js'
import { dashboardRoutes } from './modules/dashboard/routes.js'
import { exerciseRoutes } from './modules/exercises/routes.js'
import { assessmentRoutes } from './modules/assessment/routes.js'
import { Hono } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { PROJECT_DIR, config } from './config.js'
import { localSecurity } from './http/local-security.js'
import { resolveLocalProfile } from './modules/auth/local-profile.js'
import { db } from './persistence/connection.js'
import { seedPages } from './modules/library/service.js'
import { seedAreas } from './modules/curriculum/default-areas.js'
import { AppError } from './http/errors.js'
import { APP_VERSION } from './version.js'
import type { AppEnv } from './http/types.js'
import { apiMiddleware } from './http/middleware.js'
import { authRoutes } from './modules/auth/routes.js'
import { libraryRoutes } from './modules/library/routes.js'
import { uploadRoutes } from './modules/uploads/routes.js'
import { backupRoutes } from './modules/backup/routes.js'
import { curriculumRoutes } from './modules/curriculum/routes.js'
import { aiRoutes } from './modules/ai/routes.js'
import { chatRoutes } from './modules/chat/routes.js'

// Construir a aplicação não abre uma porta. Testes usam app.request().
export function createApp() {
  const app = new Hono<AppEnv>()
  app.route('/capture-api',captureRoutes())
  app.route('/mcp',mcpRoutes())
  if (config.personalLocal) {
    app.use('*', localSecurity())
    const profile = resolveLocalProfile(db, config.localOwnerId, (id) => {
      seedPages(id)
      seedAreas(db, id)
    })
    app.use('/api/*', async (c, next) => {
      c.set('userId', profile.id)
      c.set('username', profile.username)
      await next()
    })
  }
  app.onError((err, c) => {
    if (err instanceof AppError) return c.json({ error: err.message }, err.status)
    console.error('[api]', err.message)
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
  app.use('/api/*', apiMiddleware)
  app.get('/api/health', (c) => c.json({ ok: true, app: 'Cat Hub', version: APP_VERSION }))
  app.route('/api', authRoutes())
  app.route('/api', knowledgeRoutes())
  app.route('/api', processingRoutes())
  app.route('/api', searchRoutes())
  app.route('/api', sourcesRoutes())
  app.route('/api', ingestRoutes())
  app.route('/api', credentialRoutes())
  app.route('/api', mcpSettingsRoutes())
  app.route('/api', libraryRoutes())
  app.route('/api', uploadRoutes())
  app.route('/api', backupRoutes())
  app.route('/api', curriculumRoutes())
  app.route('/api', exerciseRoutes())
  app.route('/api', assessmentRoutes())
  app.route('/api', dashboardRoutes())
  app.route('/api', curriculumImportRoutes())
  app.route('/api', aiRoutes())
  app.route('/api', chatRoutes())
  app.all('/api/*', (c) => c.json({ error: 'Rota não encontrada' }, 404))
  const webDist = join(PROJECT_DIR, 'web/dist')
  if (existsSync(webDist)) {
    app.use('/*', serveStatic({ root: webDist }))
    app.get('*', (c) => c.html(readFileSync(join(webDist, 'index.html'), 'utf8')))
  }
  return app
}
