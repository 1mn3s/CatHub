import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { DATA_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { stmt } from '../../persistence/connection.js'
import { requirePage } from '../library/service.js'
import { listReferencedUploadStrings } from '../uploads/repository.js'
import { FileWorkspace } from './files.js'
import { LocalWorkspaceService } from './service.js'
import { PlanningPresentationService } from './planning.js'

const sharedStores = new Map<string, FileWorkspace>()
const sharedServices = new Map<string, LocalWorkspaceService>()
const sharedPlanners = new Map<string, PlanningPresentationService>()

function workspaceKey(user: string) {
  return `${DATA_DIR}\0${user}`
}

export function workspaceStoreFor(user: string) {
  const key = workspaceKey(user)
  let store = sharedStores.get(key)
  if (!store) {
    store = new FileWorkspace(DATA_DIR, user)
    sharedStores.set(key, store)
  }
  return store
}

export function workspaceServiceFor(user: string) {
  const key = workspaceKey(user)
  let svc = sharedServices.get(key)
  if (!svc) {
    svc = new LocalWorkspaceService(workspaceStoreFor(user))
    sharedServices.set(key, svc)
  }
  return svc
}

export function workspaceRoutes() {
  const route = new Hono<AppEnv>()
  const service = (user: string) => workspaceServiceFor(user)
  const planner = (user: string) => {
    const key = workspaceKey(user)
    let p = sharedPlanners.get(key)
    if (!p) {
      p = new PlanningPresentationService(workspaceStoreFor(user))
      sharedPlanners.set(key, p)
    }
    return p
  }
  const rootAreas = (user: string) =>
    stmt(
      'SELECT id,position FROM curriculum_items WHERE user_id=? AND parent_id IS NULL ORDER BY position,id'
    ).all(user) as Array<{ id: string; position: number }>

  route.use(
    '/workspace/appearance',
    bodyLimit({ maxSize: 16000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) })
  )
  route.get('/workspace/appearance', (c) => {
    const settings = workspaceStoreFor(c.get('userId')).read<Record<string, unknown> | null>(
      'appearance.json',
      null
    )
    return c.json({ settings })
  })
  route.put('/workspace/appearance', async (c) => {
    const raw = await c.req.json().catch(() => null)
    const payload =
      raw && typeof raw === 'object' && !Array.isArray(raw) && 'settings' in raw
        ? (raw as Record<string, unknown>).settings
        : raw
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new AppError('Configuração de aparência inválida', 400)
    }
    const store = workspaceStoreFor(c.get('userId'))
    await store.transaction(() => {
      store.write('appearance.json', payload)
    })
    return c.json({ ok: true, settings: payload })
  })

  route.use(
    '/workspace/planner',
    bodyLimit({ maxSize: 32000, onError: (c) => c.json({ error: 'Corpo muito grande' }, 413) })
  )
  route.get('/workspace/planner', async (c) => c.json(await planner(c.get('userId')).snapshot()))
  route.patch('/workspace/planner', async (c) =>
    c.json(
      await planner(c.get('userId')).update(
        await c.req.json().catch(() => null),
        rootAreas(c.get('userId'))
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
  route.delete('/workspace/learning/tasks/:date/:id', async (c) =>
    c.json(await service(c.get('userId')).deleteTask(c.req.param('date'), c.req.param('id')))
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
  route.get('/workspace/assets/orphans', (c) => {
    const uid = c.get('userId')
    return c.json(service(uid).findOrphanAssets(listReferencedUploadStrings(uid)))
  })
  route.delete('/workspace/assets/orphans', async (c) => {
    const uid = c.get('userId')
    return c.json(await service(uid).deleteOrphanAssets(listReferencedUploadStrings(uid)))
  })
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
  route.delete('/workspace/assets/:id', async (c) =>
    c.json(await service(c.get('userId')).deleteAsset(c.req.param('id')))
  )
  route.get('/workspace/assets/:id', async (c) => {
    const id = c.req.param('id')
    const wantInline = c.req.query('inline') === '1'
    const etag = `"asset-${id}-${wantInline ? 'inline' : 'dl'}"`
    if (c.req.header('if-none-match') === etag) {
      c.header('ETag', etag)
      c.header('Cache-Control', 'private, max-age=31536000, immutable')
      return c.body(null, 304)
    }
    const asset = await service(c.get('userId')).asset(id)
    const ext = asset.name.toLowerCase().split('.').pop() || ''
    const safeInlineTypes: Record<string, string> = {
      pdf: 'application/pdf',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif'
    }
    const inlineMime = wantInline ? safeInlineTypes[ext] : undefined
    if (inlineMime) {
      c.header('Content-Type', inlineMime)
      c.header(
        'Content-Disposition',
        `inline; filename*=UTF-8''${encodeURIComponent(asset.name)}`
      )
    } else {
      c.header('Content-Type', 'application/octet-stream')
      c.header(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(asset.name)}`
      )
    }
    c.header('Cache-Control', 'private, max-age=31536000, immutable')
    c.header('ETag', etag)
    c.header('X-Content-Type-Options', 'nosniff')
    return c.body(
      new Uint8Array(
        asset.bytes.buffer,
        asset.bytes.byteOffset,
        asset.bytes.byteLength
      ) as Uint8Array<ArrayBuffer>
    )
  })
  return route
}
