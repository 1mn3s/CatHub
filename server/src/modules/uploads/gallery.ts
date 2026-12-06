import { Zip, ZipPassThrough } from 'fflate'
import { AppError } from '../../http/errors.js'
import { readImage } from './service.js'
import { assertAttachmentUnlocked } from './access.js'
import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { listUploads } from './repository.js'
import { listPages } from '../library/repository.js'
import { buildUserLockMap } from '../library/service.js'
import { findBlockingLockedFolder, getUnlockedFolderIds } from '../library/folder-lock.js'
import { workspaceStoreFor } from '../local-workspace/routes.js'

export function listGallery(user: string) {
    const pages = listPages(user)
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
    const items = candidates.flatMap(item => {
      const references = pages.filter(p => p.content_json.includes(item.url))
      if (references.some(p => blocked.get(p.id))) return []
      return [{ ...item, notes: references.map(p => ({ id: p.id, title: p.title, path: pathFor(p.id) })) }]
    })
    return items
}

export function safeGalleryName(value: string) {
  const clean = value.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').slice(0, 80)
  return !clean || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? `_${clean || 'arquivo'}` : clean
}

export function galleryRoutes() {
  const routes = new Hono<AppEnv>()
  routes.get('/gallery', (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json({ items: listGallery(c.get('userId')) })
  })
  routes.get('/gallery/download', async (c) => {
    const user = c.get('userId')
    let items = listGallery(user)
    const folderFilter = c.req.query('folder')?.trim() || ''
    const idsParam = c.req.query('ids')?.trim() || ''
    if (idsParam) {
      const wanted = new Set(idsParam.split(',').map((s) => s.trim()).filter(Boolean))
      items = items.filter((item) => wanted.has(item.id))
    } else if (folderFilter) {
      items = items.filter((item) =>
        folderFilter === '__unlinked'
          ? !item.notes.length
          : item.notes.some((note) => note.path === folderFilter)
      )
    }
    if ((idsParam || folderFilter) && !items.length)
      throw new AppError('Nenhum arquivo correspondente para baixar.', 404)
    const totalBytes = items.reduce((sum, f) => sum + f.size, 0)
    if (totalBytes > 2 * 1024 * 1024 * 1024)
      throw new AppError('Download excede 2 GB. Baixe por pasta ou seleção menor.', 413)
    for (const item of items) {
      assertAttachmentUnlocked(user, item.url)
    }
    const zipLabel = idsParam
      ? 'cathub-galeria-selecao.zip'
      : folderFilter
        ? `cathub-galeria-${safeGalleryName(folderFilter === '__unlinked' ? 'sem-nota' : folderFilter)}.zip`
        : 'cathub-galeria.zip'

    const store = workspaceStoreFor(user)
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const zip = new Zip((err, chunk, final) => {
          if (cancelled) return
          if (err) {
            controller.error(err)
            return
          }
          if (chunk && chunk.length) controller.enqueue(chunk)
          if (final) controller.close()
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
              const { bytes } = await readImage(item.id, user)
              if (cancelled) return
              entry.push(bytes, true)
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
                }
                entry.push(new Uint8Array(0), true)
              } finally {
                reader.releaseLock()
              }
            }
          }
          if (!cancelled) zip.end()
        } catch (err) {
          if (!cancelled) controller.error(err)
        }
      },
      cancel() {
        cancelled = true
      }
    })

    c.header('Content-Type', 'application/zip')
    c.header('Content-Disposition', `attachment; filename="${zipLabel}"`)
    c.header('X-Gallery-Total-Bytes', String(totalBytes))
    c.header('Cache-Control', 'no-store')
    return new Response(stream, {
      status: 200,
      headers: c.res.headers
    })
  })
  return routes
}

