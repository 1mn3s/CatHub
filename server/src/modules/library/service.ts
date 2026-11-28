import { randomUUID } from 'node:crypto'
import {
  archivePageToTrash,
  collectDescendantIds,
  createPage,
  deleteTrashedPage,
  emptyDoc,
  emptyUserTrash,
  findNoteBacklinks,
  getPage,
  getPageRevisionRow,
  getTrashedPage,
  insertClonedPageRow,
  insertPageRevision,
  latestPageRevision,
  listGraphSources,
  listPageParents,
  listPageRevisionMeta,
  listPages,
  listPagesMeta,
  listPageStatsRows,
  listTrashedPages,
  movePageParent,
  pageExists,
  parsePage,
  parsePageMeta,
  pruneOldRevisions,
  searchPagesFts,
  searchPagesLike,
  setPagePinned,
  now,
  updatePageRow,
  deletePageRow,
  countAttachments
} from './repository.js'
import { cleanTitle, cleanTags, normalizeDoc, plainText } from '../../content.js'
import { pageInput, validateHierarchy } from './validation.js'
import { AppError } from '../../http/errors.js'
import { db } from '../../persistence/connection.js'

function topLevelSelection(ids: string[], parents: Map<string, string | null>) {
  const selection = new Set(ids)
  return ids.filter((id) => {
    let ancestor = parents.get(id) ?? null
    const seen = new Set<string>([id])
    while (ancestor && !seen.has(ancestor)) {
      if (selection.has(ancestor)) return false
      seen.add(ancestor)
      ancestor = parents.get(ancestor) ?? null
    }
    return true
  })
}

export function duplicatePages(userId: string, ids: string[], recursive = true) {
  const uniqueIds = [...new Set(ids)]
  if (!uniqueIds.length || uniqueIds.length > 1000)
    throw new AppError('Selecione entre 1 e 1000 itens', 400)
  let createdRootIds: string[] = []
  const copies: Array<{ sourceId: string; id: string }> = []
  db.transaction(() => {
    const allPages = listPages(userId)
    const byId = new Map(allPages.map((p) => [p.id, p]))
    const parents = new Map(allPages.map((p) => [p.id, p.parent_id]))
    const children = new Map<string, string[]>()
    for (const p of allPages) {
      if (!p.parent_id) continue
      let list = children.get(p.parent_id)
      if (!list) {
        list = []
        children.set(p.parent_id, list)
      }
      list.push(p.id)
    }
    for (const id of uniqueIds) {
      if (!byId.has(id)) throw new AppError('Página não encontrada', 404)
    }
    const roots = recursive ? topLevelSelection(uniqueIds, parents) : uniqueIds
    const date = now()
    const cloneSubtree = (sourceId: string, targetParentId: string | null, isRoot: boolean) => {
      const source = byId.get(sourceId)!
      const newId = randomUUID()
      const title = isRoot ? cleanTitle(`${source.title} (cópia)`) || 'Cópia' : source.title
      insertClonedPageRow({
        id: newId,
        user_id: userId,
        parent_id: targetParentId,
        title,
        content_json: source.content_json,
        plain_text: source.plain_text,
        tags_json: source.tags_json,
        pinned: 0,
        created_at: date,
        updated_at: date
      })
      copies.push({ sourceId, id: newId })
      if (recursive) {
        for (const childId of children.get(sourceId) || []) {
          if (copies.length >= 2000) throw new AppError('Limite de duplicação excedido', 400)
          cloneSubtree(childId, newId, false)
        }
      }
      return newId
    }
    createdRootIds = roots.map((rootId) => cloneSubtree(rootId, byId.get(rootId)!.parent_id, true))
  })()
  return { ok: true as const, ids: createdRootIds, copies }
}

/** Validate the entire batch before committing any changes. */
export function batchPages(
  userId: string,
  input: unknown,
  libraryMeta?: Record<string, { kind?: string; icon?: string }>
) {
  const data = pageInput(input)
  if (
    !Array.isArray(data.ids) ||
    !data.ids.length ||
    data.ids.length > 1000 ||
    data.ids.some((id) => typeof id !== 'string')
  ) {
    throw new AppError('Selecione entre 1 e 1000 itens', 400)
  }
  const ids = [...new Set(data.ids as string[])]
  if (
    data.action !== 'move' &&
    data.action !== 'delete' &&
    data.action !== 'pin' &&
    data.action !== 'unpin' &&
    data.action !== 'duplicate'
  ) {
    throw new AppError('Ação inválida', 400)
  }
  if (data.action === 'move' && data.parentId !== null && typeof data.parentId !== 'string')
    throw new AppError('Escolha uma pasta de destino', 400)
  if (data.action === 'duplicate') {
    return duplicatePages(userId, ids, data.recursive !== false)
  }
  let affectedIds = ids
  db.transaction(() => {
    const parents = new Map(listPageParents(userId).map((row) => [row.id, row.parent_id]))
    for (const id of ids) {
      if (!parents.has(id)) throw new AppError('Página não encontrada', 404)
    }
    const date = now()
    if (data.action === 'move') {
      const parentId = data.parentId as string | null
      const lookup = (ancestor: string) => (parents.has(ancestor) ? parents.get(ancestor) : undefined)
      for (const id of ids) validateHierarchy(id, parentId, lookup)
      // A selected child travels with its selected ancestor, preserving the subtree.
      const roots = topLevelSelection(ids, parents)
      for (const id of roots) {
        if (parents.get(id) !== parentId) {
          movePageParent(id, userId, parentId, date)
          parents.set(id, parentId)
        }
      }
    } else if (data.action === 'pin' || data.action === 'unpin') {
      const pinned = data.action === 'pin'
      for (const id of ids) setPagePinned(id, userId, pinned, date)
    } else {
      const targets = data.recursive === true ? collectDescendantIds(ids, userId) : ids
      const permanent = data.permanent === true
      affectedIds = targets
      if (!permanent) {
        const deletedAt = now()
        for (const id of targets) {
          const row = getPage(id, userId)
          if (row) archivePageToTrash(row, deletedAt, libraryMeta?.[id])
        }
      }
      for (const id of targets) deletePageRow(id, userId)
    }
  })()
  return { ok: true as const, ids: affectedIds, copies: [] as Array<{ sourceId: string; id: string }> }
}

export const seedPages = (userId: string) => {
  const content = {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Seu conhecimento, no seu ritmo.' }]
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Este é o seu espaço pessoal de estudo. Crie páginas e subpáginas, adicione imagens, registre correções e organize seus materiais.'
          }
        ]
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Comece pela árvore de páginas à esquerda, ou abra uma das quatro áreas permanentes do Senac.'
          }
        ]
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Programação geral' }] }]
          },
          {
            type: 'listItem',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Infraestrutura geral' }] }
            ]
          },
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Redes gerais' }] }]
          },
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'IoT geral' }] }]
          }
        ]
      }
    ]
  }
  const home = createPage(userId, 'Bem-vindo ao LM Study Hub', null, content, ['Início'])
  const sections = [
    'Programação',
    'Infraestrutura',
    'Redes',
    'IoT',
    'Português',
    'Matemática',
    'Inglês',
    'Alemão',
    'Japonês',
    'Certificações'
  ]
  for (const name of sections) createPage(userId, name, null, emptyDoc(), [name])
  return home
}

export function requirePage(id: string, userId: string) {
  const page = getPage(id, userId)
  if (!page) throw new AppError('Página não encontrada', 404)
  return page
}

function escapeLike(value: string) {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')
}

export function searchPages(userId: string, search = '', tag = '') {
  const query = search.trim().slice(0, 160),
    filter = tag.trim().slice(0, 40).toLowerCase()
  let rows
  if (!query) {
    rows = listPagesMeta(userId)
  } else {
    const tokens = query.match(/[\p{L}\p{N}_]+/gu)
    let ftsRows = null as ReturnType<typeof searchPagesFts> | null
    if (tokens && tokens.length && tokens.join(' ').length === query.replace(/\s+/g, ' ').length) {
      try {
        const ftsExpr = tokens.map((t) => `"${t.replaceAll('"', '""')}"*`).join(' ')
        const matched = searchPagesFts(userId, ftsExpr)
        if (matched.length > 0) ftsRows = matched
      } catch {
        ftsRows = null
      }
    }
    rows = ftsRows ?? searchPagesLike(userId, `%${escapeLike(query.toLowerCase())}%`)
  }
  const parsed = rows.map(parsePageMeta)
  return filter ? parsed.filter((p) => p.tags.some((t) => t.toLowerCase() === filter)) : parsed
}

export function pageBacklinks(id: string, userId: string) {
  if (!pageExists(id, userId)) throw new AppError('Página não encontrada', 404)
  return findNoteBacklinks(userId, id)
}

export function addPage(userId: string, input: unknown) {
  const data = pageInput(input)
  const parentId = typeof data.parentId === 'string' ? data.parentId : null
  if (parentId && !pageExists(parentId, userId)) throw new AppError('Página-mãe não encontrada', 400)
  let content: unknown = emptyDoc()
  try {
    if ('content' in data) content = normalizeDoc(data.content)
  } catch {
    throw new AppError('Conteúdo não suportado ou excede o limite', 400)
  }
  return parsePage(createPage(userId, cleanTitle(data.title) || 'Sem título', parentId, content))
}
export function editPage(id: string, userId: string, input: unknown) {
  const existing = requirePage(id, userId),
    data = pageInput(input)
  const title = 'title' in data ? cleanTitle(data.title) : existing.title
  if (!title) throw new AppError('Título obrigatório', 400)
  const parentId =
    'parentId' in data
      ? typeof data.parentId === 'string'
        ? data.parentId
        : null
      : existing.parent_id
  if (parentId !== existing.parent_id) {
    validateHierarchy(id, parentId, (ancestor) => getPage(ancestor, userId)?.parent_id)
  }
  let contentJson = existing.content_json,
    plain = existing.plain_text
  if ('content' in data) {
    try {
      const normalized = normalizeDoc(data.content)
      contentJson = JSON.stringify(normalized)
      plain = plainText(normalized)
    } catch {
      throw new AppError('Conteúdo não suportado ou excede o limite', 400)
    }
  }
  const updated = {
    ...existing,
    parent_id: parentId,
    title,
    content_json: contentJson,
    plain_text: plain,
    tags_json: 'tags' in data ? JSON.stringify(cleanTags(data.tags)) : existing.tags_json,
    pinned: 'pinned' in data ? (data.pinned === true ? 1 : 0) : existing.pinned,
    updated_at: now()
  }
  // Auto-snapshot previous state if content changed and last snapshot is >5 minutes old
  if (contentJson !== existing.content_json) {
    const latest = latestPageRevision(id, userId)
    const fiveMinAgo = Date.now() - 5 * 60 * 1000
    const shouldSnapshot =
      !latest ||
      (Date.parse(latest.created_at) < fiveMinAgo && latest.content_json !== existing.content_json)
    if (shouldSnapshot) {
      insertPageRevision({
        id: randomUUID(),
        page_id: id,
        user_id: userId,
        title: existing.title,
        content_json: existing.content_json,
        plain_text: existing.plain_text,
        reason: 'auto',
        created_at: now()
      })
      pruneOldRevisions(id, userId, 30)
    }
  }
  updatePageRow(updated)
  return parsePage(updated)
}
export function removePage(
  id: string,
  userId: string,
  recursive = false,
  permanent = false,
  libraryMeta?: Record<string, { kind?: string; icon?: string }>
) {
  if (!pageExists(id, userId)) throw new AppError('Página não encontrada', 404)
  const targets = recursive ? collectDescendantIds([id], userId) : [id]
  db.transaction(() => {
    if (!permanent) {
      const deletedAt = now()
      for (const targetId of targets) {
        const row = getPage(targetId, userId)
        if (row) archivePageToTrash(row, deletedAt, libraryMeta?.[targetId])
      }
    }
    for (const targetId of targets) deletePageRow(targetId, userId)
  })()
  return targets
}

export function listTrash(userId: string) {
  return listTrashedPages(userId).map((row) => ({
    id: row.id,
    parentId: row.parent_id,
    title: row.title,
    preview: row.plain_text.slice(0, 180),
    tags: JSON.parse(row.tags_json) as string[],
    pinned: !!row.pinned,
    metaKind: row.meta_kind,
    metaIcon: row.meta_icon,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at
  }))
}

export function restoreTrashItem(id: string, userId: string) {
  const item = getTrashedPage(id, userId)
  if (!item) throw new AppError('Item não encontrado na lixeira', 404)
  let restoredMeta: { id: string; kind: 'folder' | 'document'; icon: string } | null = null
  const restored = db.transaction(() => {
    const parentActive = item.parent_id && pageExists(item.parent_id, userId)
    const targetParent = parentActive ? item.parent_id : null
    const date = now()
    insertClonedPageRow({
      id: item.id,
      user_id: userId,
      parent_id: targetParent,
      title: item.title,
      content_json: item.content_json,
      plain_text: item.plain_text,
      tags_json: item.tags_json,
      pinned: item.pinned,
      created_at: item.created_at,
      updated_at: date
    })
    deleteTrashedPage(item.id, userId)
    if (item.meta_kind === 'folder' || item.meta_kind === 'document') {
      restoredMeta = {
        id: item.id,
        kind: item.meta_kind,
        icon: item.meta_icon || (item.meta_kind === 'folder' ? 'folder' : 'file')
      }
    }
    return parsePage(getPage(item.id, userId)!)
  })()
  return { page: restored, restoredMeta }
}

export function purgeTrashItem(id: string, userId: string) {
  if (!deleteTrashedPage(id, userId)) throw new AppError('Item não encontrado na lixeira', 404)
  return { ok: true }
}

export function clearUserTrash(userId: string) {
  return { ok: true, deleted: emptyUserTrash(userId) }
}

export function getPageRevisions(pageId: string, userId: string) {
  if (!pageExists(pageId, userId)) throw new AppError('Página não encontrada', 404)
  return listPageRevisionMeta(pageId, userId).map((r) => ({
    id: r.id,
    pageId: r.page_id,
    title: r.title,
    reason: r.reason,
    preview: r.preview,
    createdAt: r.created_at
  }))
}

export function createManualRevision(pageId: string, userId: string, reason = 'manual') {
  const page = requirePage(pageId, userId)
  const id = randomUUID()
  const createdAt = now()
  insertPageRevision({
    id,
    page_id: page.id,
    user_id: userId,
    title: page.title,
    content_json: page.content_json,
    plain_text: page.plain_text,
    reason: reason.slice(0, 40),
    created_at: createdAt
  })
  pruneOldRevisions(page.id, userId, 30)
  return {
    id,
    pageId: page.id,
    title: page.title,
    reason,
    preview: page.plain_text.slice(0, 160),
    createdAt
  }
}

export function getPageRevision(pageId: string, revId: string, userId: string) {
  if (!pageExists(pageId, userId)) throw new AppError('Página não encontrada', 404)
  const rev = getPageRevisionRow(revId, pageId, userId)
  if (!rev) throw new AppError('Versão não encontrada', 404)
  return {
    id: rev.id,
    pageId: rev.page_id,
    title: rev.title,
    content: JSON.parse(rev.content_json),
    plainText: rev.plain_text,
    reason: rev.reason,
    createdAt: rev.created_at
  }
}

export function restorePageRevision(pageId: string, revId: string, userId: string) {
  const current = requirePage(pageId, userId)
  const rev = getPageRevisionRow(revId, pageId, userId)
  if (!rev) throw new AppError('Versão não encontrada', 404)
  return db.transaction(() => {
    insertPageRevision({
      id: randomUUID(),
      page_id: current.id,
      user_id: userId,
      title: current.title,
      content_json: current.content_json,
      plain_text: current.plain_text,
      reason: 'before-restore',
      created_at: now()
    })
    const updated = {
      ...current,
      title: rev.title,
      content_json: rev.content_json,
      plain_text: rev.plain_text,
      updated_at: now()
    }
    updatePageRow(updated)
    pruneOldRevisions(current.id, userId, 30)
    return parsePage(updated)
  })()
}

export function knowledgeGraph(
  userId: string,
  libraryMeta?: Record<string, { kind?: string; icon?: string }>
) {
  const { pages, lessonLinks } = listGraphSources(userId)
  const pageIds = new Set(pages.map((p) => p.id))
  const edges: Array<{ source: string; target: string; kind: 'wikilink' | 'hierarchy' | 'lesson' }> =
    []
  const edgeKeys = new Set<string>()
  const degree = new Map<string, number>()
  const bump = (id: string) => degree.set(id, (degree.get(id) || 0) + 1)
  const addEdge = (source: string, target: string, kind: 'wikilink' | 'hierarchy' | 'lesson') => {
    if (source === target) return
    const key = `${source}->${target}:${kind}`
    if (edgeKeys.has(key)) return
    edgeKeys.add(key)
    edges.push({ source, target, kind })
    bump(source)
    bump(target)
  }

  const wikiRegex = /#document=([a-z0-9-]{1,100})/gi
  for (const p of pages) {
    if (p.parent_id && pageIds.has(p.parent_id)) {
      addEdge(p.parent_id, p.id, 'hierarchy')
    }
    wikiRegex.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = wikiRegex.exec(p.content_json)) !== null) {
      const targetId = match[1]
      if (pageIds.has(targetId)) addEdge(p.id, targetId, 'wikilink')
    }
  }

  const lessonNodes = new Map<string, { id: string; title: string }>()
  for (const link of lessonLinks) {
    if (!pageIds.has(link.page_id)) continue
    const nodeId = `lesson:${link.lesson_id}`
    if (!lessonNodes.has(nodeId)) lessonNodes.set(nodeId, { id: nodeId, title: link.lesson_title })
    addEdge(nodeId, link.page_id, 'lesson')
  }

  const nodes = [
    ...pages.map((p) => ({
      id: p.id,
      entityId: p.id,
      title: p.title,
      kind: (libraryMeta?.[p.id]?.kind === 'folder' ? 'folder' : 'note') as
        | 'folder'
        | 'note'
        | 'lesson',
      parentId: p.parent_id,
      pinned: !!p.pinned,
      degree: degree.get(p.id) || 0,
      orphan: (degree.get(p.id) || 0) === 0
    })),
    ...[...lessonNodes.values()].map((l) => ({
      id: l.id,
      entityId: l.id.slice('lesson:'.length),
      title: l.title,
      kind: 'lesson' as const,
      parentId: null as string | null,
      pinned: false,
      degree: degree.get(l.id) || 0,
      orphan: false
    }))
  ]

  return { nodes, edges }
}
export function libraryTags(userId: string) {
  const tags = new Map<string, number>()
  for (const p of listPageStatsRows(userId))
    for (const tag of JSON.parse(p.tags_json) as string[]) tags.set(tag, (tags.get(tag) || 0) + 1)
  return [...tags.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
}
export function libraryStats(userId: string) {
  const pages = listPageStatsRows(userId),
    tags = new Set<string>(),
    weekAgo = Date.now() - 7 * 86400000
  let updatedThisWeek = 0
  for (const p of pages) {
    for (const tag of JSON.parse(p.tags_json) as string[]) tags.add(tag)
    if (new Date(p.updated_at).getTime() > weekAgo) updatedThisWeek++
  }
  return {
    pages: pages.length,
    tags: tags.size,
    updatedThisWeek,
    attachments: countAttachments(userId)
  }
}
