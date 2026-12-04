import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import * as service from './service.js'
import { getDistributionCatalog } from './registry.js'

export function pluginRoutes() {
  const routes = new Hono<AppEnv>()
  routes.get('/plugins', (c) =>
    c.json({
      plugins: service.listPlugins(c.get('userId')),
      modules: service.listAllSubmodules(c.get('userId'))
    })
  )
  routes.get('/plugins/modules', (c) => c.json({ modules: service.listAllSubmodules(c.get('userId')) }))
  routes.get('/plugins/catalog', (c) => c.json(getDistributionCatalog()))
  routes.post('/plugins/validate-manifest', async (c) => {
    const body = await c.req.json().catch(() => null)
    const result = service.checkExternalManifest(body)
    return c.json(result, result.valid ? 200 : 400)
  })
  routes.get('/plugins/:id', (c) =>
    c.json({ plugin: service.getPlugin(c.get('userId'), c.req.param('id')) })
  )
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
