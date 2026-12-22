import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { config, DATA_DIR, UPLOAD_DIR } from './config.js'
import { closeDb } from './persistence/connection.js'
import { stopFolderAutoSyncSchedule } from './modules/sync/folder-sync.js'
import { githubSync } from './modules/github-sync/service.js'
import { stopMirrorSchedule } from './modules/backup/mirror.js'
import { getLogFilePath, logError, logFatal, logInfo, logWarn } from './diagnostics/logger.js'
import { APP_VERSION } from './version.js'
import { startNotebookWorker, stopNotebookWorker } from './modules/notebooks/service.js'
import { videoDownloads } from './modules/plugin-runtime/video-downloads.js'
import { cleanupOrphanVideoTempDirs } from './modules/plugin-runtime/video.js'
import { initCatAudioRuntime, shutdownCatAudioRuntime } from './modules/plugin-runtime/audio.js'

let closing = false
let server: ReturnType<typeof serve> | null = null
const shutdown = (exitCode = 0) => {
  if (closing) return
  closing = true
  stopFolderAutoSyncSchedule()
  githubSync.stop()
  stopNotebookWorker()
  stopMirrorSchedule()
  videoDownloads.cancelAll()
  shutdownCatAudioRuntime()
  logInfo('server.shutdown', 'Encerrando servidor CatHub e confirmando persistência local')
  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    try {
      closeDb()
      logInfo('server.shutdown', 'Persistência local (SQLite/cofre) encerrada com segurança')
    } catch (err) {
      logError('server.shutdown', 'Falha ao encerrar persistência local', err)
    }
    process.exit(exitCode)
  }
  if (server) {
    server.close(finish)
    setTimeout(() => {
      try {
        ;(server as { closeAllConnections?: () => void } | null)?.closeAllConnections?.()
      } catch {
        /* ignore */
      }
    }, 2500).unref()
  } else {
    finish()
    return
  }
  setTimeout(finish, 4500).unref()
}

process.on('uncaughtException', (err) => {
  logFatal('process.uncaughtException', err.message || 'Exceção não tratada', err)
  console.error('[FATAL uncaughtException]', err)
  shutdown(1)
})

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason)
  logFatal('process.unhandledRejection', msg || 'Promise rejeitada sem tratamento', reason)
  console.error('[FATAL unhandledRejection]', reason)
})

process.on('warning', (warning) => {
  logWarn('process.warning', `${warning.name}: ${warning.message}`)
})

cleanupOrphanVideoTempDirs()
initCatAudioRuntime()
const app = createApp({ onShutdown: () => shutdown(0) })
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
server = serve({ fetch: app.fetch, port: config.port, hostname: config.host })

process.once('SIGINT', () => shutdown(0))
process.once('SIGTERM', () => shutdown(0))
