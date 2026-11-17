import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { config, DATA_DIR } from './config.js'

const app = createApp()
console.info(`[LM Study Hub] http://${config.host}:${config.port}  |  data: ${DATA_DIR}`)
serve({ fetch: app.fetch, port: config.port, hostname: config.host })
