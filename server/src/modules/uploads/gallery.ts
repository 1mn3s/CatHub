import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import { Zip, ZipPassThrough } from 'fflate'
import { UPLOAD_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { checkImageAccess } from './service.js'
import { assertAttachmentUnlocked, listAttachmentRefsMap } from './access.js'
import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { stmt } from '../../persistence/connection.js'
import { listUploads } from './repository.js'
import { buildUserLockMap } from '../library/service.js'
import { findBlockingLockedFolder, getUnlockedFolderIds } from '../library/folder-lock.js'
import { workspaceStoreFor } from '../local-workspace/routes.js'

export function listGallery(user: string) {
    const pages = stmt(
      'SELECT id, parent_id, title FROM pages WHERE user_id=? ORDER BY pinned DESC, updated_at DESC'
    ).all(user) as Array<{ id: string; parent_id: string | null; title: string }>
    const byId = new Map(pages.map(p => [p.id, p]))
    const pathFor = (id: string) => {
      const parts: string[] = [], seen = new Set<string>()
      let page = byId.get(id)
      while (page && !seen.has(page.id)) {
        seen.add(page.id)
        parts.unshift(page.title)
        page = page.parent_id ? byId.get(page.parent_id) : undefined
      }
      return parts.join(' / ')
    }
    const store = workspaceStoreFor(user)
    const assets = store.read<Record<string, { name: string; size: number }>>('assets/index.json', {})
    const candidates = [
      ...listUploads(user).map(f => ({ id: f.id, name: f.original_name, size: f.size, mime: f.mime, url: `/api/uploads/${f.id}` })),
      ...Object.entries(assets).map(([id, f]) => ({ id, ...f, mime: '', url: `/api/workspace/assets/${id}` }))
    ]
    const lockMap = buildUserLockMap(user), unlocked = getUnlockedFolderIds(user)
    const blocked = new Map(pages.map(p => [p.id, findBlockingLockedFolder(p.id, lockMap, unlocked) !== null]))
    const refsMap = listAttachmentRefsMap(user)
    const items = candidates.flatMap(item => {
      const refIds = refsMap.get(item.url) || []
      const references = refIds.map(id => byId.get(id)).filter((p): p is { id: string; parent_id: string | null; title: string } => Boolean(p))
      if (references.some(p => blocked.get(p.id))) return []
      return [{ ...item, notes: references.map(p => ({ id: p.id, title: p.title, path: pathFor(p.id) })) }]
    })
    return items
}

export function safeGalleryName(value: string) {
  const clean = value.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').slice(0, 80)
  return !clean || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? `_${clean || 'arquivo'}` : clean
}

function galleryItemKind(item: { name: string; mime: string }): 'image' | 'video' | 'audio' | 'document' {
  if (item.mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif)$/i.test(item.name)) return 'image'
  if (item.mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv|mkv|avi|ts|3gp|flv)$/i.test(item.name)) return 'video'
  if (item.mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(item.name)) return 'audio'
  return 'document'
}

const activeGalleryDownloads = new Set<string>()
const MAX_CONCURRENT_GALLERY_DOWNLOADS = 2

type DownloadTicket = {
  userId: string
  folderFilter: string
  ids: string[]
  kindFilter: string
  expiresAt: number
}
const downloadTickets = new Map<string, DownloadTicket>()

function pruneDownloadTickets() {
  const now = Date.now()
  for (const [key, ticket] of downloadTickets) {
    if (ticket.expiresAt <= now) downloadTickets.delete(key)
  }
  if (downloadTickets.size > 32) {
    const oldest = [...downloadTickets.keys()].slice(0, downloadTickets.size - 32)
    for (const k of oldest) downloadTickets.delete(k)
  }
}

async function handleGalleryDownload(
  c: {
    get: (k: 'userId') => string
    header: (k: string, v: string) => void
    res: { headers: Headers }
  },
  params: { folderFilter: string; ids: string[]; kindFilter: string }
) {
  const user = c.get('userId')
  if (activeGalleryDownloads.has(user) || activeGalleryDownloads.size >= MAX_CONCURRENT_GALLERY_DOWNLOADS) {
    throw new AppError('Já há um download de galeria em andamento. Aguarde a conclusão.', 429)
  }
  let items = listGallery(user)
  const { folderFilter, ids, kindFilter } = params
  if (ids.length) {
    const wanted = new Set(ids)
    items = items.filter((item) => wanted.has(item.id))
  } else {
    if (folderFilter) {
      items = items.filter((item) =>
        folderFilter === '__unlinked'
          ? !item.notes.length
          : item.notes.some((note) => note.path === folderFilter)
      )
    }
    if (kindFilter && ['image', 'video', 'audio', 'document'].includes(kindFilter)) {
      items = items.filter((item) => galleryItemKind(item) === kindFilter)
    }
  }
  if ((ids.length || folderFilter || kindFilter) && !items.length)
    throw new AppError('Nenhum arquivo correspondente para baixar.', 404)
  const totalBytes = items.reduce((sum, f) => sum + f.size, 0)
  for (const item of items) {
    assertAttachmentUnlocked(user, item.url)
  }
  const zipLabel = ids.length
    ? 'cathub-galeria-selecao.zip'
    : folderFilter
      ? `cathub-galeria-${safeGalleryName(folderFilter === '__unlinked' ? 'sem-nota' : folderFilter)}.zip`
      : kindFilter
        ? `cathub-galeria-${safeGalleryName(kindFilter)}.zip`
        : 'cathub-galeria.zip'

  const store = workspaceStoreFor(user)
  activeGalleryDownloads.add(user)
  let released = false
  const releaseSlot = () => {
    if (!released) {
      released = true
      activeGalleryDownloads.delete(user)
    }
  }
  let cancelled = false
  let resumePull: (() => void) | null = null
  const waitForDemand = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (cancelled || (controller.desiredSize ?? 1) > 0) return Promise.resolve()
    return new Promise<void>((resolve) => {
      resumePull = resolve
    })
  }
  const stream = new ReadableStream<Uint8Array>(
    {
      async start(controller) {
        const zip = new Zip((err, chunk, final) => {
          if (cancelled) return
          if (err) {
            releaseSlot()
            controller.error(err)
            return
          }
          if (chunk && chunk.length) controller.enqueue(chunk)
          if (final) {
            releaseSlot()
            controller.close()
          }
        })
        try {
          for (const item of items) {
            if (cancelled) return
            const folder = item.notes[0]?.path.split(' / ').map(safeGalleryName).join('/') || 'Sem nota'
            const name = safeGalleryName(item.name)
            const dot = name.lastIndexOf('.')
            const filename = dot > 0 ? `${name.slice(0, dot)}--${item.id}${name.slice(dot)}` : `${name}--${item.id}`
            const entry = new ZipPassThrough(`Galeria/${folder}/${filename}`)
            zip.add(entry)
            if (item.url.startsWith('/api/uploads/')) {
              const row = checkImageAccess(item.id, user)
              const fileStream = createReadStream(join(UPLOAD_DIR, row.stored_name))
              try {
                for await (const chunk of fileStream) {
                  if (cancelled) {
                    fileStream.destroy()
                    return
                  }
                  const buf = chunk instanceof Uint8Array ? chunk : Buffer.from(chunk)
                  if (buf.length) entry.push(buf, false)
                  await waitForDemand(controller)
                }
                entry.push(new Uint8Array(0), true)
              } finally {
                fileStream.destroy()
              }
            } else {
              const reader = store.byteStream(`assets/${item.id}.bin`).getReader()
              try {
                while (true) {
                  if (cancelled) {
                    await reader.cancel()
                    return
                  }
                  const { done, value } = await reader.read()
                  if (done) break
                  if (value && value.length) entry.push(value, false)
                  await waitForDemand(controller)
                }
                entry.push(new Uint8Array(0), true)
              } finally {
                reader.releaseLock()
              }
            }
          }
          if (!cancelled) zip.end()
        } catch (err) {
          releaseSlot()
          if (!cancelled) controller.error(err)
        } finally {
          if (cancelled) releaseSlot()
        }
      },
      pull() {
        if (resumePull) {
          const fn = resumePull
          resumePull = null
          fn()
        }
      },
      cancel() {
        cancelled = true
        releaseSlot()
        if (resumePull) {
          const fn = resumePull
          resumePull = null
          fn()
        }
      }
    },
    { highWaterMark: 4 }
  )

  c.header('Content-Type', 'application/zip')
  c.header('Content-Disposition', `attachment; filename="${zipLabel}"`)
  c.header('X-Gallery-Total-Bytes', String(totalBytes))
  c.header('Cache-Control', 'no-store')
  return new Response(stream, {
    status: 200,
    headers: c.res.headers
  })
}

export function galleryRoutes() {
  const routes = new Hono<AppEnv>()
  routes.get('/gallery', (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json({ items: listGallery(c.get('userId')) })
  })
  routes.post('/gallery/download/prepare', async (c) => {
    pruneDownloadTickets()
    const body = (await c.req.json().catch(() => ({}))) as {
      folder?: unknown
      kind?: unknown
      ids?: unknown
    }
    const folderFilter = typeof body?.folder === 'string' ? body.folder.trim() : ''
    const kindFilter = typeof body?.kind === 'string' ? body.kind.trim() : ''
    const ids = Array.isArray(body?.ids)
      ? body.ids.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())
      : []
    const token = randomUUID()
    downloadTickets.set(token, {
      userId: c.get('userId'),
      folderFilter,
      ids,
      kindFilter,
      expiresAt: Date.now() + 2 * 60_000
    })
    return c.json({ token }, 201)
  })
  routes.get('/gallery/download', async (c) => {
    const token = c.req.query('token')?.trim() || ''
    if (token) {
      pruneDownloadTickets()
      const ticket = downloadTickets.get(token)
      if (!ticket || ticket.userId !== c.get('userId') || ticket.expiresAt <= Date.now()) {
        throw new AppError('Link de download expirado ou inválido. Tente novamente.', 404)
      }
      downloadTickets.delete(token)
      return handleGalleryDownload(c, {
        folderFilter: ticket.folderFilter,
        ids: ticket.ids,
        kindFilter: ticket.kindFilter
      })
    }
    const folderFilter = c.req.query('folder')?.trim() || ''
    const kindFilter = c.req.query('kind')?.trim() || ''
    const idsParam = c.req.query('ids')?.trim() || ''
    const ids = idsParam ? idsParam.split(',').map((s) => s.trim()).filter(Boolean) : []
    return handleGalleryDownload(c, { folderFilter, ids, kindFilter })
  })
  routes.post('/gallery/download', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      folder?: unknown
      kind?: unknown
      ids?: unknown
    }
    const folderFilter = typeof body?.folder === 'string' ? body.folder.trim() : ''
    const kindFilter = typeof body?.kind === 'string' ? body.kind.trim() : ''
    const ids = Array.isArray(body?.ids)
      ? body.ids.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())
      : []
    return handleGalleryDownload(c, { folderFilter, ids, kindFilter })
  })
  return routes
}

