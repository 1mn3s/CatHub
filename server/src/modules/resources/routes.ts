import { Hono } from 'hono'
import { readFileSync } from 'node:fs'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import * as service from './service.js'

export function resourceRoutes() {
  const routes = new Hono<AppEnv>()

  routes.get('/resources', (c) => {
    const pluginId = c.req.query('pluginId') || undefined
    return c.json(service.listResources(c.get('userId'), pluginId))
  })

  routes.get('/resources/settings', (c) => {
    return c.json({ settings: service.getResourceSettings(c.get('userId')) })
  })

  routes.patch('/resources/settings', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json({ settings: service.updateResourceSettings(c.get('userId'), body) })
  })

  routes.post('/resources/:id/download', async (c) => {
    const state = await service.startResourceDownload(c.get('userId'), c.req.param('id'))
    return c.json({ transfer: state }, 202)
  })

  routes.post('/resources/:id/pause', (c) => {
    const state = service.pauseResourceDownload(c.get('userId'), c.req.param('id'))
    return c.json({ transfer: state })
  })

  routes.post('/resources/:id/cancel', (c) => {
    const state = service.cancelResourceDownload(c.get('userId'), c.req.param('id'))
    return c.json({ transfer: state })
  })

  routes.post('/resources/import', async (c) => {
    const contentType = c.req.header('content-type') || ''
    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData()
      const file = form.get('file')
      const pluginId = String(form.get('pluginId') || '').trim()
      const resourceId = String(form.get('resourceId') || '').trim() || undefined
      const name = String(form.get('name') || '').trim() || undefined
      const license = String(form.get('license') || '').trim() || undefined
      if (!(file instanceof File)) {
        throw new AppError('Arquivo obrigatório no campo "file"', 400)
      }
      if (file.size > 150 * 1024 * 1024) {
        throw new AppError('Importação via navegador limitada a 150 MB por arquivo', 413)
      }
      const buffer = Buffer.from(await file.arrayBuffer())
      const result = await service.importManualResource(c.get('userId'), {
        pluginId,
        resourceId,
        name,
        license,
        fileName: file.name,
        buffer
      })
      return c.json({ resource: result }, 201)
    }
    throw new AppError('Use multipart/form-data para importar arquivos locais', 400)
  })

  routes.get('/resources/:id/file', (c) => {
    const file = service.readInstalledResourceFile(c.get('userId'), c.req.param('id'))
    if (file.sizeBytes > 25 * 1024 * 1024) {
      throw new AppError('Arquivo grande demais para leitura direta via HTTP (>25 MB)', 413)
    }
    const content = readFileSync(file.filePath)
    c.header('content-disposition', `inline; filename="${file.fileName}"`)
    return c.body(content, 200, { 'content-type': 'application/octet-stream' })
  })

  routes.delete('/resources/:id', (c) => {
    return c.json(service.deleteInstalledResource(c.get('userId'), c.req.param('id')))
  })

  return routes
}
