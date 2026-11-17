import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { saveImage, readImage } from './service.js'
import { maxImage, extFromMime } from './validation.js'

export function uploadRoutes() {
  const routes = new Hono<AppEnv>()
  routes.post('/uploads', async (c) => {
    if (Number(c.req.header('content-length') || 0) > maxImage + 200_000)
      throw new AppError('Imagem deve ter no máximo 5 MB', 413)
    const body = await c.req.parseBody().catch(() => null)
    return c.json(await saveImage(c.get('userId'), body?.file), 201)
  })
  routes.get('/uploads/:id', (c) => {
    const image = readImage(c.req.param('id'), c.get('userId'))
    c.header('Content-Type', image.mime)
    c.header('Content-Disposition', `inline; filename="image${extFromMime[image.mime] || '.bin'}"`)
    c.header('Cache-Control', 'private, max-age=3600')
    c.header('X-Content-Type-Options', 'nosniff')
    return c.body(Uint8Array.from(image.bytes).buffer as ArrayBuffer)
  })
  return routes
}
