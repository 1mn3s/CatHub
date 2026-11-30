import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import * as service from './service.js'

export function pluginRoutes() {
  const routes = new Hono<AppEnv>()
  routes.get('/plugins', (c) => c.json({ plugins: service.listPlugins(c.get('userId')) }))
  routes.patch('/plugins/:id', async (c) =>
    c.json({
      plugin: service.updatePluginState(
        c.get('userId'),
        c.req.param('id'),
        await c.req.json().catch(() => null)
      )
    })
  )
  return routes
}
