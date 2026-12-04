import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import * as service from './service.js'
import * as installer from './installer.js'
import { getDistributionCatalog } from './registry.js'

export function pluginRoutes() {
  const routes = new Hono<AppEnv>()

  routes.get('/plugins', (c) =>
    c.json({
      plugins: service.listPlugins(c.get('userId')),
      modules: service.listAllSubmodules(c.get('userId')),
      catalogSettings: installer.getPluginCatalogSettings(c.get('userId'))
    })
  )

  routes.get('/plugins/modules', (c) => c.json({ modules: service.listAllSubmodules(c.get('userId')) }))
  routes.get('/plugins/catalog', (c) => c.json(getDistributionCatalog()))
  routes.post('/plugins/refresh-catalog', async c => {
    const packages = await installer.refreshRemotePluginCatalog(c.get('userId'))
    return c.json({ count: packages.length })
  })

  routes.get('/plugins/catalog-settings', (c) =>
    c.json({ settings: installer.getPluginCatalogSettings(c.get('userId')) })
  )
  routes.patch('/plugins/catalog-settings', async (c) =>
    c.json({
      settings: installer.updatePluginCatalogSettings(
        c.get('userId'),
        await c.req.json().catch(() => null)
      )
    })
  )

  routes.post('/plugins/validate-manifest', async (c) => {
    const body = await c.req.json().catch(() => null)
    const result = service.checkExternalManifest(body)
    return c.json(result, result.valid ? 200 : 400)
  })

  // Import standalone .cathub-plugin.json package (multipart upload or raw JSON)
  routes.post('/plugins/import', async (c) => {
    const contentType = c.req.header('content-type') || ''
    let rawText = ''
    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData()
      const file = form.get('file')
      if (!(file instanceof File)) throw new AppError('Arquivo .cathub-plugin.json obrigatório', 400)
      if (file.size > 15 * 1024 * 1024) throw new AppError('Pacote acima do limite de 15 MB', 400)
      rawText = await file.text()
    } else {
      rawText = await c.req.text()
    }
    const installed = installer.installPluginFromPackageText(c.get('userId'), rawText, {
      sourceKind: 'import'
    })
    return c.json({ installed, plugin: service.getPlugin(c.get('userId'), installed.id) }, 201)
  })

  // Download & install plugin from catalog or local plugins-workspace/dist-packages
  routes.post('/plugins/:id/install', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { url?: string } | null
    const installed = await installer.downloadAndInstallPlugin(c.get('userId'), c.req.param('id'), {
      overrideUrl: typeof body?.url === 'string' ? body.url : undefined
    })
    return c.json({ installed, plugin: service.getPlugin(c.get('userId'), installed.id) }, 201)
  })

  // Uninstall external/downloaded plugin cleanly
  routes.delete('/plugins/:id/uninstall', (c) =>
    c.json(installer.uninstallPluginPackage(c.get('userId'), c.req.param('id')))
  )

  // Serve self-contained HTML srcDoc for opaque-origin sandboxed iframe execution
  routes.get('/plugins/installed/:id/srcdoc', (c) => {
    const html = installer.buildInstalledPluginSrcDoc(c.get('userId'), c.req.param('id'))
    return c.json({ html })
  })

  // Serve sandboxed assets for an installed plugin safely
  routes.get('/plugins/installed/:id/files/*', (c) => {
    const id = c.req.param('id')
    const prefix = `/api/plugins/installed/${encodeURIComponent(id)}/files/`
    const rawPrefix = `/api/plugins/installed/${id}/files/`
    const fullPath = c.req.path
    const relPath = fullPath.startsWith(prefix)
      ? fullPath.slice(prefix.length)
      : fullPath.startsWith(rawPrefix)
        ? fullPath.slice(rawPrefix.length)
        : 'index.html'
    const asset = installer.readInstalledPluginAsset(c.get('userId'), id, relPath)
    c.header('Cache-Control', 'no-store')
    c.header('X-Content-Type-Options', 'nosniff')
    return c.body(new Uint8Array(asset.content), 200, { 'content-type': asset.contentType })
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
