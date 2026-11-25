import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { DATA_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { requirePage } from '../library/service.js'
import { FileWorkspace } from './files.js'
import { LocalWorkspaceService } from './service.js'
import { PlanningPresentationService } from './planning.js'
import { allItems } from '../curriculum/service.js'

export function workspaceRoutes() {
  const route = new Hono<AppEnv>()
  const service = (user: string) => new LocalWorkspaceService(new FileWorkspace(DATA_DIR, user))
  const planner = (user: string) =>
    new PlanningPresentationService(new FileWorkspace(DATA_DIR, user))
  route.use(
    '/workspace/planner',
    bodyLimit({ maxSize: 32000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) })
  )
  route.get('/workspace/planner', async (c) => c.json(await planner(c.get('userId')).snapshot()))
  route.patch('/workspace/planner', async (c) =>
    c.json(
      await planner(c.get('userId')).update(
        await c.req.json().catch(() => null),
        allItems(c.get('userId')).filter((item) => item.parentId === null)
      )
    )
  )
  for (const path of ['/workspace/learning*', '/workspace/time/*', '/workspace/library'])
    route.use(
      path,
      bodyLimit({ maxSize: 512000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) })
    )
  route.get('/workspace/library', async (c) => c.json(await service(c.get('userId')).library()))
  route.patch('/workspace/library', async (c) => {
    const input = await c.req.json().catch(() => null)
    if (!input || typeof input.id !== 'string') throw new AppError('Página inválida', 400)
    requirePage(input.id, c.get('userId'))
    return c.json(await service(c.get('userId')).library(input))
  })
  route.get('/workspace/learning', async (c) => c.json(await service(c.get('userId')).snapshot()))
  route.put('/workspace/learning/:kind', async (c) =>
    c.json(
      await service(c.get('userId')).configure(
        c.req.param('kind'),
        await c.req.json().catch(() => null)
      )
    )
  )
  route.post('/workspace/learning/tasks', async (c) =>
    c.json(await service(c.get('userId')).task(await c.req.json().catch(() => null)), 201)
  )
  route.post('/workspace/time/manual', async (c) =>
    c.json(await service(c.get('userId')).manual(await c.req.json().catch(() => null)), 201)
  )
  route.post('/workspace/time/:action', async (c) =>
    c.json(
      await service(c.get('userId')).command(
        c.req.param('action'),
        await c.req.json().catch(() => null)
      )
    )
  )
  route.get('/workspace/backup', async (c) => c.json(await service(c.get('userId')).backup()))
  route.post(
    '/workspace/assets',
    bodyLimit({
      maxSize: 21 * 1024 * 1024,
      onError: (c) => c.json({ error: 'Anexo excede o limite de 20 MB' }, 413)
    }),
    async (c) => {
      const body = await c.req.parseBody().catch(() => null),
        file = body?.file
      if (!(file instanceof File)) throw new AppError('Selecione um arquivo', 400)
      return c.json(
        await service(c.get('userId')).saveAsset(
          new Uint8Array(await file.arrayBuffer()),
          file.name
        ),
        201
      )
    }
  )
  route.get('/workspace/assets/:id', async (c) => {
    const asset = await service(c.get('userId')).asset(c.req.param('id'))
    c.header('Content-Type', 'application/octet-stream')
    c.header(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(asset.name)}`
    )
    c.header('X-Content-Type-Options', 'nosniff')
    return c.body(Uint8Array.from(asset.bytes).buffer as ArrayBuffer)
  })
  return route
}
