import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { getPlugin } from '../plugins/service.js'
import * as service from './service.js'

export function pluginRuntimeRoutes() {
  const routes = new Hono<AppEnv>()

  routes.get('/plugin-runtime/capabilities', async (c) => {
    return c.json(await service.getRuntimeCapabilities())
  })

  routes.post('/plugin-runtime/proxy', async (c) => {
    const body = await c.req.json().catch(() => null)
    const apiPlugin = getPlugin(c.get('userId'), 'catapi')
    const allowLocalhost = apiPlugin.config.allowLocalhost !== false
    return c.json(await service.executeSafeProxy(body, { allowLocalhost }))
  })

  routes.post('/plugin-runtime/network/dns', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await service.runDnsLookup(body))
  })

  routes.post('/plugin-runtime/network/tcp', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await service.runTcpCheck(body))
  })

  routes.get('/plugin-runtime/network/interfaces', (c) => {
    return c.json({ interfaces: service.listLocalNetworkInterfaces() })
  })

  routes.get('/plugin-runtime/terminal/allowed', (c) => {
    return c.json({ commands: service.getAllowedLocalTerminalCommands() })
  })

  routes.post('/plugin-runtime/terminal/exec', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await service.runRestrictedLocalTerminalCommand(c.get('userId'), body))
  })

  return routes
}
