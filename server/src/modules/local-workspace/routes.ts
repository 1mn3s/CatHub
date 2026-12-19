import { assertAttachmentUnlocked } from '../uploads/access.js'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from '../../http/types.js'
import { DATA_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { isByteRangeHeader, parseByteRange } from '../../http/byte-range.js'
import { stmt } from '../../persistence/connection.js'
import { requirePage } from '../library/service.js'
import { iterateReferencedUploadStrings } from '../uploads/repository.js'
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
  route.get('/workspace/backup', async (c) => c.json(offlineVault.exportValue(await service(c.get('userId')).backup())))
  route.get('/workspace/assets/orphans', (c) => {
    const uid = c.get('userId')
    return c.json(service(uid).findOrphanAssets(iterateReferencedUploadStrings(uid)))
  })
  route.delete('/workspace/assets/orphans', async (c) => {
    const uid = c.get('userId')
    return c.json(await service(uid).deleteOrphanAssets(iterateReferencedUploadStrings(uid)))
  })
  route.post(
    '/workspace/assets',
    async (c) => {
      if (c.req.header('content-type')?.split(';')[0].trim() === 'application/octet-stream') {
        let name: string
        try {
          name = decodeURIComponent(c.req.header('x-file-name') || '')
        } catch {
          throw new AppError('Nome de arquivo inválido', 400)
        }
        if (!c.req.raw.body) throw new AppError('Selecione um arquivo', 400)
        return c.json(await service(c.get('userId')).saveAssetStream(c.req.raw.body, name), 201)
      }
      const body = await c.req.parseBody().catch(() => null),
        file = body?.file
      if (!(file instanceof File)) throw new AppError('Selecione um arquivo', 400)
      return c.json(
        await service(c.get('userId')).saveAssetStream(
          file.stream(),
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
    assertAttachmentUnlocked(c.get('userId'), `/api/workspace/assets/${id}`)
    const wantInline = c.req.query('inline') === '1'
    const etag = `"asset-${id}-${wantInline ? 'inline' : 'dl'}"`
    const asset = await service(c.get('userId')).assetInfo(id)
    if (c.req.header('if-none-match') === etag) {
      c.header('ETag', etag)
      c.header('Cache-Control', 'private, no-store')
      return c.body(null, 304)
    }
    const ext = asset.name.toLowerCase().split('.').pop() || ''
    const safeInlineTypes: Record<string, string> = {
      pdf: 'application/pdf',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
      mp4: 'video/mp4',
      webm: 'video/webm',
      m4v: 'video/mp4',
      mov: 'video/quicktime',
      ogv: 'video/ogg',
      mkv: 'video/x-matroska',
      avi: 'video/x-msvideo',
      ts: 'video/mp2t',
      '3gp': 'video/3gpp',
      flv: 'video/x-flv'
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
    c.header('Cache-Control', 'private, no-store')
    c.header('ETag', etag)
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Accept-Ranges', 'bytes')
    const rangeHeader = c.req.header('range')
    const ifRange = c.req.header('if-range')
    const store = workspaceStoreFor(c.get('userId'))
    if (rangeHeader && isByteRangeHeader(rangeHeader) && (!ifRange || ifRange === etag)) {
      const range = parseByteRange(rangeHeader, asset.size)
      if (!range) {
        c.header('Content-Range', `bytes */${asset.size}`)
        return c.body(null, 416)
      }
      c.header('Content-Range', `bytes ${range.start}-${range.end}/${asset.size}`)
      c.header('Content-Length', String(range.end - range.start + 1))
      if (c.req.method === 'HEAD') return c.body(null, 206)
      return c.body(store.byteStream(`assets/${id}.bin`, range), 206)
    }
    c.header('Content-Length', String(asset.size))
    if (c.req.method === 'HEAD') return c.body(null)
    return c.body(store.byteStream(`assets/${id}.bin`))
  })
  return route
}
