import {
  createPage,
  emptyDoc,
  getPage,
  listPages,
  parsePage,
  now,
  updatePageRow,
  deletePageRow,
  countAttachments
} from './repository.js'
import { cleanTitle, cleanTags, normalizeDoc, plainText } from '../../content.js'
import { pageInput, validateHierarchy } from './validation.js'
import { AppError } from '../../http/errors.js'
import { db } from '../../persistence/connection.js'

/** Validate the entire batch before committing any changes. */
export function batchPages(userId: string, input: unknown) {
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
  if (data.action !== 'move' && data.action !== 'delete') throw new AppError('Ação inválida', 400)
  if (data.action === 'move' && data.parentId !== null && typeof data.parentId !== 'string')
    throw new AppError('Escolha uma pasta de destino', 400)
  db.transaction(() => {
    ids.forEach((id) => requirePage(id, userId))
    if (data.action === 'move') {
      const parentId = data.parentId as string | null
      ids.forEach((id) =>
        validateHierarchy(id, parentId, (ancestor) => getPage(ancestor, userId)?.parent_id)
      )
      // A selected child travels with its selected ancestor, preserving the subtree.
      const selection = new Set(ids)
      for (const id of ids) {
        let ancestor = getPage(id, userId)!.parent_id
        let nested = false
        while (ancestor) {
          if (selection.has(ancestor)) {
            nested = true
            break
          }
          ancestor = getPage(ancestor, userId)?.parent_id ?? null
        }
        if (!nested) editPage(id, userId, { parentId })
      }
    } else ids.forEach((id) => removePage(id, userId))
  })()
  return { ok: true, ids }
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
export function searchPages(userId: string, search = '', tag = '') {
  const query = search.trim().slice(0, 160).toLowerCase(),
    filter = tag.trim().slice(0, 40).toLowerCase()
  return listPages(userId)
    .map(parsePage)
    .filter(
      (p) => !query || `${p.title} ${p.plainText} ${p.tags.join(' ')}`.toLowerCase().includes(query)
    )
    .filter((p) => !filter || p.tags.some((t) => t.toLowerCase() === filter))
    .map(({ content, plainText, ...rest }) => ({ ...rest, preview: plainText.slice(0, 180) }))
}
export function addPage(userId: string, input: unknown) {
  const data = pageInput(input)
  const parentId = typeof data.parentId === 'string' ? data.parentId : null
  if (parentId && !getPage(parentId, userId)) throw new AppError('Página-mãe não encontrada', 400)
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
  validateHierarchy(id, parentId, (ancestor) => getPage(ancestor, userId)?.parent_id)
  let content, plain
  try {
    content = 'content' in data ? normalizeDoc(data.content) : JSON.parse(existing.content_json)
    plain = 'content' in data ? plainText(content) : existing.plain_text
  } catch {
    throw new AppError('Conteúdo não suportado ou excede o limite', 400)
  }
  updatePageRow({
    ...existing,
    parent_id: parentId,
    title,
    content_json: JSON.stringify(content),
    plain_text: plain,
    tags_json: 'tags' in data ? JSON.stringify(cleanTags(data.tags)) : existing.tags_json,
    pinned: 'pinned' in data ? (data.pinned === true ? 1 : 0) : existing.pinned,
    updated_at: now()
  })
  return parsePage(requirePage(id, userId))
}
export function removePage(id: string, userId: string) {
  requirePage(id, userId)
  deletePageRow(id, userId)
}
export function libraryTags(userId: string) {
  const tags = new Map<string, number>()
  for (const p of listPages(userId))
    for (const tag of JSON.parse(p.tags_json) as string[]) tags.set(tag, (tags.get(tag) || 0) + 1)
  return [...tags.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
}
export function libraryStats(userId: string) {
  const pages = listPages(userId),
    tags = new Set<string>()
  for (const p of pages) for (const tag of JSON.parse(p.tags_json) as string[]) tags.add(tag)
  return {
    pages: pages.length,
    tags: tags.size,
    updatedThisWeek: pages.filter(
      (p) => Date.now() - new Date(p.updated_at).getTime() < 7 * 86400000
    ).length,
    attachments: countAttachments(userId)
  }
}
