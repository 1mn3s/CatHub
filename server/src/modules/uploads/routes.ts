import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { saveImage, readImage, checkImageAccess, findOrphanUploads, deleteOrphanUploads } from './service.js'
import { maxImage, extFromMime } from './validation.js'

export function uploadRoutes() {
  const routes = new Hono<AppEnv>()
  routes.post('/uploads', async (c) => {
    if (Number(c.req.header('content-length') || 0) > maxImage + 200_000)
      throw new AppError('Imagem deve ter no máximo 5 MB', 413)
    const body = await c.req.parseBody().catch(() => null)
    return c.json(await saveImage(c.get('userId'), body?.file), 201)
  })
  routes.get('/uploads/orphans', (c) => {
    const result = findOrphanUploads(c.get('userId'))
    return c.json({ count: result.count, totalBytes: result.totalBytes, items: result.items })
  })
  routes.delete('/uploads/orphans', async (c) => {
    return c.json(await deleteOrphanUploads(c.get('userId')))
  })
  routes.get('/uploads/:id', async (c) => {
    const id = c.req.param('id')
    const etag = `"upload-${id}"`
    checkImageAccess(id, c.get('userId'))
    if (c.req.header('if-none-match') === etag) {
      c.header('ETag', etag)
      c.header('Cache-Control', 'private, no-store')
      return c.body(null, 304)
    }
    const image = await readImage(id, c.get('userId'))
    c.header('Content-Type', image.mime)
    c.header('Content-Disposition', `inline; filename="image${extFromMime[image.mime] || '.bin'}"`)
    c.header('Cache-Control', 'private, no-store')
    c.header('ETag', etag)
    c.header('X-Content-Type-Options', 'nosniff')
    return c.body(
      new Uint8Array(
        image.bytes.buffer,
        image.bytes.byteOffset,
        image.bytes.byteLength
      ) as Uint8Array<ArrayBuffer>
    )
  })
  return routes
}
