import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { config, DATA_DIR, UPLOAD_DIR } from './config.js'
import { closeDb } from './persistence/connection.js'
import { stopFolderAutoSyncSchedule } from './modules/sync/folder-sync.js'
import { getLogFilePath, logFatal, logInfo, logWarn } from './diagnostics/logger.js'
import { APP_VERSION } from './version.js'
import { startNotebookWorker, stopNotebookWorker } from './modules/notebooks/service.js'

process.on('uncaughtException', (err) => {
  logFatal('process.uncaughtException', err.message || 'Exceção não tratada', err)
  console.error('[FATAL uncaughtException]', err)
})

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason)
  logFatal('process.unhandledRejection', msg || 'Promise rejeitada sem tratamento', reason)
  console.error('[FATAL unhandledRejection]', reason)
})

process.on('warning', (warning) => {
  logWarn('process.warning', `${warning.name}: ${warning.message}`)
})

const app = createApp()
startNotebookWorker()
logInfo('server.startup', 'Servidor CatHub iniciado', {
  version: APP_VERSION,
  node: process.version,
  platform: process.platform,
  mode: config.mode,
  host: config.host,
  port: config.port,
  dataDir: DATA_DIR,
  uploadDir: UPLOAD_DIR,
  logFile: getLogFilePath()
})
console.info(
  `[LM Study Hub] http://${config.host}:${config.port}  |  data: ${DATA_DIR}  |  logs: ${getLogFilePath()}`
)
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host })

let closing = false
const shutdown = () => {
  if (closing) return
  closing = true
  stopFolderAutoSyncSchedule()
  stopNotebookWorker()
  logInfo('server.shutdown', 'Encerrando servidor CatHub')
  server.close(() => {
    closeDb()
    process.exit(0)
  })
  setTimeout(() => {
    closeDb()
    process.exit(0)
  }, 3000).unref()
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
