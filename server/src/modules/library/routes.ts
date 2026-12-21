import { config } from '../../config.js'
import { stmt } from '../../persistence/connection.js'
import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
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
  requireUnlockedPageAccess,
  restorePageRevision,
  restoreTrashItem,
  searchPages,
  setFolderPassword,
  unlockFolder,
  libraryTags,
  libraryStats
} from './service.js'
import { fetchClipPage } from './clip-preview.js'
import { importOfflineNote } from './offline-import.js'
import { toMarkdown } from '../../content.js'
import { workspaceServiceFor } from '../local-workspace/routes.js'

const pageEtag = (version: number) => `"v${version}"`

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code)
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : ''
    })
}

function extractReadableHtml(html: string) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()).slice(0, 140) : ''
  const metaDesc =
    /<meta[^>]+(?:name=["']description["']|property=["']og:description["'])[^>]+content=["']([^"']+)["']/i.exec(
      html
    )?.[1] || ''
  const mainMatch =
    /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html) ||
    /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html) ||
    /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html)
  const bodyHtml = (mainMatch ? mainMatch[1] : html)
    .replace(/<(script|style|noscript|svg|nav|footer|header|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  const paragraphs: string[] = []
  const pRegex = /<(?:p|h1|h2|h3|li|blockquote)\b[^>]*>([\s\S]*?)<\/(?:p|h1|h2|h3|li|blockquote)>/gi
  let m: RegExpExecArray | null
  while ((m = pRegex.exec(bodyHtml)) !== null && paragraphs.join('\n\n').length < 4000) {
    const clean = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    if (clean.length >= 25) paragraphs.push(clean)
  }
  const excerpt = (
    paragraphs.length > 0
      ? paragraphs.slice(0, 12).join('\n\n')
      : decodeHtmlEntities(metaDesc || bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
  ).slice(0, 4000)
  return { title, excerpt }
}

export function libraryRoutes() {
  const routes = new Hono<AppEnv>()
  if (config.personalLocal) {
    routes.get('/pages/:id/drafts', (c) => {
      const id = c.req.param('id'), user = c.get('userId')
      requireUnlockedPageAccess(id, user)
      c.header('Cache-Control', 'no-store')
      const row = stmt(`SELECT writer, revision, base_version AS baseVersion, patch, saved_at AS savedAt
        FROM local_page_drafts WHERE user_id=? AND page_id=? ORDER BY saved_at DESC, rowid DESC LIMIT 1`)
        .get(user, id) as { patch: string } | undefined
      return c.json({ draft: row ? { ...row, id, patch: JSON.parse(row.patch) } : null })
    })
    routes.post('/pages/:id/drafts', async (c) => {
      const body = await c.req.json().catch(() => null)
      const id = c.req.param('id'), user = c.get('userId')
      requireUnlockedPageAccess(id, user)
      const { writer, revision, baseVersion, patch } = body || {}
      if (typeof writer !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(writer) ||
          !Number.isSafeInteger(revision) || revision < 1)
        throw new AppError('Revisão de rascunho inválida.', 400)
      if (body.remove === true) {
        stmt('DELETE FROM local_page_drafts WHERE user_id=? AND page_id=? AND writer=? AND revision<=?')
          .run(user, id, writer, revision)
      } else {
        if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
            (baseVersion != null && (!Number.isSafeInteger(baseVersion) || baseVersion < 1)))
          throw new AppError('Rascunho inválido.', 400)
        const result = stmt(`INSERT INTO local_page_drafts(user_id,page_id,writer,revision,base_version,patch,saved_at)
          VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,page_id,writer) DO UPDATE SET
          revision=excluded.revision, base_version=excluded.base_version, patch=excluded.patch, saved_at=excluded.saved_at
          WHERE excluded.revision > local_page_drafts.revision`)
          .run(user, id, writer, revision, baseVersion ?? null, JSON.stringify(patch), Date.now())
        if (!result.changes) throw new AppError('Já existe um rascunho mais recente.', 409)
      }
      return c.json({ ok: true })
    })
  }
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
  routes.post('/pages/clip-preview', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { url?: unknown } | null
    const rawUrl = typeof body?.url === 'string' ? body.url.trim() : ''
    let page: Awaited<ReturnType<typeof fetchClipPage>>
    try {
      page = await fetchClipPage(rawUrl)
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError('N?o foi poss?vel acessar a p?gina. Cole o trecho manualmente.', 502)
    }
    const { text, contentType } = page
    const extracted = contentType.includes('text/plain')
      ? { title: new URL(page.url).hostname, excerpt: text.trim().slice(0, 4000) }
      : extractReadableHtml(text)
    return c.json({
      url: page.url,
      title: extracted.title || new URL(page.url).hostname,
      excerpt: extracted.excerpt,
      capturedAt: new Date().toISOString()
    })
  })
  routes.post('/pages/offline-import', async (c) =>
    c.json(importOfflineNote(c.get('userId'), await c.req.json().catch(() => null))))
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
