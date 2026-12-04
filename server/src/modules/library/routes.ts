import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { parsePage } from './repository.js'
import {
  addPage,
  batchPages,
  clearUserTrash,
  createManualRevision,
  duplicatePages,
  editPage,
  getPageRevision,
  getPageRevisions,
  knowledgeGraph,
  listTrash,
  pageBacklinks,
  purgeTrashItem,
  relockFolder,
  removeFolderPassword,
  removePage,
  requirePage,
  requireUnlockedPage,
  restorePageRevision,
  restoreTrashItem,
  searchPages,
  setFolderPassword,
  unlockFolder,
  libraryTags,
  libraryStats
} from './service.js'
import { toMarkdown } from '../../content.js'
import { workspaceServiceFor } from '../local-workspace/routes.js'

const pageEtag = (version: number) => `"v${version}"`

export function libraryRoutes() {
  const routes = new Hono<AppEnv>()
  routes.get('/pages', (c) => {
    const all = searchPages(c.get('userId'), c.req.query('search'), c.req.query('tag'))
    const rawLimit = c.req.query('limit')
    if (rawLimit !== undefined && rawLimit !== '') {
      const limit = Math.max(1, Math.min(500, Math.floor(Number(rawLimit) || 100)))
      const offset = Math.max(0, Math.floor(Number(c.req.query('offset') || 0)))
      const pages = all.slice(offset, offset + limit)
      return c.json({ pages, total: all.length, hasMore: offset + pages.length < all.length })
    }
    return c.json({ pages: all })
  })
  routes.post('/pages/batch', async (c) => {
    const uid = c.get('userId')
    const body = await c.req.json().catch(() => null)
    const isDelete =
      body && typeof body === 'object' && 'action' in body && (body as { action?: unknown }).action === 'delete'
    const libraryMeta = isDelete ? await workspaceServiceFor(uid).library() : undefined
    const result = batchPages(uid, body, libraryMeta)
    if (body && typeof body === 'object' && 'action' in body) {
      const action = (body as { action?: unknown }).action
      if (action === 'delete') await workspaceServiceFor(uid).pruneLibrary(result.ids)
      else if (action === 'duplicate' && result.copies.length)
        await workspaceServiceFor(uid).copyLibraryMetadata(result.copies)
    }
    return c.json(result)
  })
  routes.get('/graph', async (c) => {
    const uid = c.get('userId')
    const meta = await workspaceServiceFor(uid).library()
    return c.json(knowledgeGraph(uid, meta))
  })
  routes.get('/trash', (c) => c.json({ items: listTrash(c.get('userId')) }))
  routes.post('/trash/:id/restore', async (c) => {
    const uid = c.get('userId')
    const { page, restoredMeta } = restoreTrashItem(c.req.param('id'), uid)
    if (restoredMeta) {
      await workspaceServiceFor(uid).library(restoredMeta)
    }
    c.header('ETag', pageEtag(page.version))
    return c.json({ page })
  })
  routes.delete('/trash/:id', (c) => c.json(purgeTrashItem(c.req.param('id'), c.get('userId'))))
  routes.delete('/trash', (c) => c.json(clearUserTrash(c.get('userId'))))
  routes.get('/pages/:id/revisions', (c) =>
    c.json({ revisions: getPageRevisions(c.req.param('id'), c.get('userId')) })
  )
  routes.post('/pages/:id/revisions', (c) =>
    c.json({ revision: createManualRevision(c.req.param('id'), c.get('userId'), 'manual') }, 201)
  )
  routes.get('/pages/:id/revisions/:revId', (c) =>
    c.json({
      revision: getPageRevision(c.req.param('id'), c.req.param('revId'), c.get('userId'))
    })
  )
  routes.post('/pages/:id/revisions/:revId/restore', (c) => {
    const page = restorePageRevision(c.req.param('id'), c.req.param('revId'), c.get('userId'))
    c.header('ETag', pageEtag(page.version))
    return c.json({ page })
  })
  routes.get('/pages/:id/backlinks', (c) =>
    c.json(pageBacklinks(c.req.param('id'), c.get('userId')))
  )
  routes.get('/pages/:id', (c) => {
    const page = parsePage(requireUnlockedPage(c.req.param('id'), c.get('userId')))
    c.header('ETag', pageEtag(page.version))
    return c.json({ page })
  })
  routes.post('/pages/:id/unlock', async (c) =>
    c.json(unlockFolder(c.req.param('id'), c.get('userId'), await c.req.json().catch(() => null)))
  )
  routes.post('/pages/:id/lock-session', (c) =>
    c.json(relockFolder(c.req.param('id'), c.get('userId')))
  )
  routes.post('/pages/:id/password', async (c) =>
    c.json(setFolderPassword(c.req.param('id'), c.get('userId'), await c.req.json().catch(() => null)))
  )
  routes.delete('/pages/:id/password', async (c) =>
    c.json(removeFolderPassword(c.req.param('id'), c.get('userId'), await c.req.json().catch(() => null)))
  )
  routes.post('/pages', async (c) => {
    const page = addPage(c.get('userId'), await c.req.json().catch(() => null))
    c.header('ETag', pageEtag(page.version))
    return c.json({ page }, 201)
  })
  routes.post('/pages/:id/duplicate', async (c) => {
    const uid = c.get('userId')
    const id = c.req.param('id')
    const recursive = c.req.query('recursive') !== 'false'
    const result = duplicatePages(uid, [id], recursive)
    if (result.copies.length) await workspaceServiceFor(uid).copyLibraryMetadata(result.copies)
    const page = parsePage(requirePage(result.ids[0], uid))
    c.header('ETag', pageEtag(page.version))
    return c.json({ page, ids: result.ids, copies: result.copies }, 201)
  })
  routes.patch('/pages/:id', async (c) => {
    const page = editPage(
      c.req.param('id'),
      c.get('userId'),
      await c.req.json().catch(() => null),
      c.req.header('if-match')
    )
    c.header('ETag', pageEtag(page.version))
    return c.json({ page })
  })
  routes.delete('/pages/:id', async (c) => {
    const uid = c.get('userId')
    const recursive = c.req.query('recursive') === 'true'
    const permanent = c.req.query('permanent') === 'true'
    const libraryMeta = permanent ? undefined : await workspaceServiceFor(uid).library()
    const deletedIds = removePage(c.req.param('id'), uid, recursive, permanent, libraryMeta)
    await workspaceServiceFor(uid).pruneLibrary(deletedIds)
    return c.json({ ok: true, ids: deletedIds })
  })
  routes.get('/tags', (c) => c.json({ tags: libraryTags(c.get('userId')) }))
  routes.get('/stats', (c) => c.json(libraryStats(c.get('userId'))))
  routes.get('/pages/:id/markdown', (c) => {
    const p = requireUnlockedPage(c.req.param('id'), c.get('userId'))
    const title = p.title.replace(/[\\/*?:"<>|\r\n]/g, '-').slice(0, 75)
    c.header('Content-Type', 'text/markdown; charset=utf-8')
    c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(title)}.md`)
    return c.body(`# ${p.title}\n\n${toMarkdown(JSON.parse(p.content_json))}`)
  })
  return routes
}
