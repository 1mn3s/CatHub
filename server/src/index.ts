import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { config, DATA_DIR } from './config.js'
import { closeDb } from './persistence/connection.js'

const app = createApp()
console.info(`[LM Study Hub] http://${config.host}:${config.port}  |  data: ${DATA_DIR}`)
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host })

let closing = false
const shutdown = () => {
  if (closing) return
  closing = true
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
