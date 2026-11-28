import { randomUUID } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import { kinds, statuses } from './types.js'
import type { CurriculumItem, Kind, ItemValues, ItemDetail } from './types.js'
import * as repo from './repository.js'
import { object, kindValue, parentValue, positionValue, validateValues } from './validation.js'

const defaults: ItemValues = {
  title: '',
  description: '',
  priority: 'normal',
  difficulty: 'beginner',
  estimatedMinutes: 0,
  tags: [],
  status: 'diagnose',
  topicType: 'topic'
}
export function requireItem(userId: string, id: string) {
  const item = repo.row(userId, id)
  if (!item) throw new AppError('Conteúdo não encontrado', 404)
  return item
}
function validateParent(userId: string, kind: Kind, parentId: string | null, id?: string) {
  if (kind === 'area') {
    if (parentId !== null) throw new AppError('Áreas devem ficar na raiz', 400)
    return
  }
  if (!parentId) throw new AppError('Selecione um destino', 400)
  const parent = requireItem(userId, parentId)
  if (parent.kind !== kinds[kinds.indexOf(kind) - 1])
    throw new AppError('Nível de destino incompatível', 400)
  const visited = new Set(id ? [id] : [])
  let ancestor: repo.SearchRow | undefined = parent
  while (ancestor) {
    if (visited.has(ancestor.id)) throw new AppError('Não é permitido criar ciclos', 400)
    visited.add(ancestor.id)
    ancestor = ancestor.parent_id ? requireItem(userId, ancestor.parent_id) : undefined
  }
}
function tagsMap(userId: string) {
  const map = new Map<string, string[]>()
  for (const tag of repo.allTags(userId)) {
    let list = map.get(tag.item_id)
    if (!list) {
      list = []
      map.set(tag.item_id, list)
    }
    list.push(tag.name)
  }
  return map
}
export function allItems(userId: string): CurriculumItem[] {
  const rows = repo.rows(userId),
    byId = new Map(rows.map((item) => [item.id, item])),
    tags = tagsMap(userId)
  const progress = new Map(rows.map((item) => [item.id, { total: 0, mastered: 0, percent: 0 }]))
  for (const topic of rows) {
    if (topic.kind !== 'topic') continue
    let item: repo.SearchRow | undefined = topic
    while (item) {
      const count = progress.get(item.id)!
      count.total++
      if (topic.status === 'mastered') count.mastered++
      item = item.parent_id ? byId.get(item.parent_id) : undefined
    }
  }
  return rows.map((item) => {
    const count = progress.get(item.id)!
    count.percent = count.total ? Math.round((100 * count.mastered) / count.total) : 0
    return {
      id: item.id,
      kind: item.kind,
      parentId: item.parent_id,
      title: item.title,
      description: item.description,
      position: item.position,
      priority: item.priority,
      difficulty: item.difficulty,
      estimatedMinutes: item.estimated_minutes,
      tags: tags.get(item.id) || [],
      status: item.status,
      topicType: item.topic_type,
      createdAt: item.created_at,
      updatedAt: item.updated_at,
      progress: count
    }
  })
}
export function listItems(userId: string, filters: Record<string, string | undefined> = {}) {
  const items = allItems(userId),
    byId = new Map(items.map((item) => [item.id, item]))
  const search = (filters.search || '').trim().toLocaleLowerCase('pt-BR').slice(0, 160)
  if (filters.kind) kindValue(filters.kind)
  if (filters.status && !statuses.includes(filters.status as (typeof statuses)[number]))
    throw new AppError('Status inválido', 400)
  if (filters.priority && !['low', 'normal', 'high', 'urgent'].includes(filters.priority))
    throw new AppError('Prioridade inválida', 400)
  if (filters.difficulty && !['beginner', 'intermediate', 'advanced'].includes(filters.difficulty))
    throw new AppError('Dificuldade inválida', 400)
  const texts = search
    ? new Map(repo.lessonTexts(userId).map((item) => [item.item_id, item.plain_text]))
    : null
  const tagFilter = filters.tag ? filters.tag.trim().toLowerCase() : ''
  const matched = items.filter(
    (item) =>
      (!search ||
        `${item.title} ${item.description} ${item.tags.join(' ')} ${texts?.get(item.id) || ''}`
          .toLocaleLowerCase('pt-BR')
          .includes(search)) &&
      (!filters.kind || item.kind === filters.kind) &&
      (!filters.status || item.status === filters.status) &&
      (!filters.priority || item.priority === filters.priority) &&
      (!filters.difficulty || item.difficulty === filters.difficulty) &&
      (!tagFilter || item.tags.some((tag) => tag.toLowerCase() === tagFilter))
  )
  const visible = new Set<string>()
  for (const match of matched) {
    let node: CurriculumItem | undefined = match
    while (node) {
      visible.add(node.id)
      node = node.parentId ? byId.get(node.parentId) : undefined
    }
  }
  return {
    items: items.filter((item) => visible.has(item.id)),
    matchedIds: matched.map((item) => item.id)
  }
}
export function detail(userId: string, id: string): ItemDetail {
  const item = requireItem(userId, id)
  const p = repo.itemProgress(userId, id)
  const total = p.total || 0,
    mastered = p.mastered || 0
  return {
    id: item.id,
    kind: item.kind,
    parentId: item.parent_id,
    title: item.title,
    description: item.description,
    position: item.position,
    priority: item.priority,
    difficulty: item.difficulty,
    estimatedMinutes: item.estimated_minutes,
    tags: repo.itemTags(userId, id),
    status: item.status,
    topicType: item.topic_type,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
    progress: {
      total,
      mastered,
      percent: total ? Math.round((100 * mastered) / total) : 0
    },
    content: repo.content(userId, id),
    linkedNotes: repo.notes(userId, id)
  }
}
function assertCapacity(userId: string, count = 1) {
  if (repo.countItems(userId) + count > 10000)
    throw new AppError('O currículo suporta até 10 mil itens por conta', 400)
}
function insertAt(userId: string, id: string, parentId: string | null, index?: number) {
  const ids = repo
    .siblings(userId, parentId)
    .map((item) => item.id)
    .filter((value) => value !== id)
  ids.splice(Math.min(index ?? ids.length, ids.length), 0, id)
  repo.setOrder(userId, ids)
}
export function createItem(userId: string, input: unknown) {
  const data = object(input),
    kind = kindValue(data.kind),
    parentId = parentValue(data.parentId ?? null),
    position = positionValue(data.position)
  const { kind: _, parentId: __, position: ___, ...fields } = data
  const values = { ...defaults, ...validateValues(fields, kind) }
  const id = randomUUID()
  repo.atomic(() => {
    assertCapacity(userId)
    validateParent(userId, kind, parentId)
    repo.insertItem(userId, id, kind, parentId, 0, values)
    insertAt(userId, id, parentId, position)
  })
  return detail(userId, id)
}
export function editItem(userId: string, id: string, input: unknown) {
  repo.atomic(() => {
    const current = requireItem(userId, id),
      values = validateValues(object(input), current.kind, true)
    repo.updateItem(userId, id, values)
  })
  return detail(userId, id)
}
export function moveItem(userId: string, id: string, input: unknown) {
  const data = object(input)
  if (Object.keys(data).some((key) => !['parentId', 'position'].includes(key)))
    throw new AppError('Campos de movimentação inválidos', 400)
  const parentId = parentValue(data.parentId),
    position = positionValue(data.position)
  repo.atomic(() => {
    const current = requireItem(userId, id)
    validateParent(userId, current.kind, parentId, id)
    repo.moveItem(userId, id, parentId)
    if (current.parent_id !== parentId)
      repo.setOrder(
        userId,
        repo.siblings(userId, current.parent_id).map((item) => item.id)
      )
    insertAt(userId, id, parentId, position)
  })
  return detail(userId, id)
}
export function descendants(items: CurriculumItem[], id: string): CurriculumItem[] {
  const byId = new Map<string, CurriculumItem>()
  const childrenMap = new Map<string | null, CurriculumItem[]>()
  for (const item of items) {
    byId.set(item.id, item)
    let list = childrenMap.get(item.parentId)
    if (!list) {
      list = []
      childrenMap.set(item.parentId, list)
    }
    list.push(item)
  }
  const result: CurriculumItem[] = []
  const visit = (item: CurriculumItem) => {
    result.push(item)
    const kids = childrenMap.get(item.id)
    if (!kids) return
    kids.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
    for (const child of kids) visit(child)
  }
  const root = byId.get(id)
  if (root) visit(root)
  return result
}
export function duplicateItem(userId: string, id: string, input: unknown) {
  const data = object(input)
  if (Object.keys(data).some((key) => !['parentId', 'position'].includes(key)))
    throw new AppError('Campos de duplicação inválidos', 400)
  const ids = new Map<string, string>()
  let copiedId = ''
  repo.atomic(() => {
    const source = requireItem(userId, id),
      parentId = 'parentId' in data ? parentValue(data.parentId) : source.parent_id
    validateParent(userId, source.kind, parentId)
    const branch = descendants(allItems(userId), id)
    assertCapacity(userId, branch.length)
    for (const item of branch) {
      const nextId = randomUUID()
      ids.set(item.id, nextId)
      const target = item.id === id ? parentId : ids.get(item.parentId!)!
      repo.insertItem(userId, nextId, item.kind, target, item.position, {
        ...defaults,
        ...item,
        title: item.id === id ? `${item.title.slice(0, 152)} (cópia)` : item.title,
        status: item.status || 'diagnose',
        topicType: item.topicType || 'topic',
        content: repo.content(userId, item.id) || undefined
      })
      if (item.kind === 'lesson')
        for (const note of repo.notes(userId, item.id)) repo.linkNote(userId, nextId, note.id)
    }
    copiedId = ids.get(id)!
    insertAt(
      userId,
      copiedId,
      parentId,
      positionValue(data.position) ??
        (source.parent_id === parentId ? source.position + 1 : undefined)
    )
  })
  return detail(userId, copiedId)
}
export function removeItem(userId: string, id: string, subtree: boolean) {
  repo.atomic(() => {
    const item = requireItem(userId, id)
    if (repo.siblings(userId, id).length && !subtree)
      throw new AppError('Este conteúdo possui filhos. Confirme a exclusão da subárvore.', 409)
    repo.deleteItem(userId, id)
    repo.setOrder(
      userId,
      repo.siblings(userId, item.parent_id).map((child) => child.id)
    )
  })
}
export function linkLessonNote(userId: string, id: string, pageId: string, remove = false) {
  repo.atomic(() => {
    if (requireItem(userId, id).kind !== 'lesson')
      throw new AppError('Vincule notas a uma aula', 400)
    if (!repo.ownedPage(userId, pageId)) throw new AppError('Nota não encontrada', 404)
    if (!remove) {
      const linked = repo.notes(userId, id)
      if (linked.length >= 1000 && !linked.some((note) => note.id === pageId))
        throw new AppError('Limite de mil notas por aula', 400)
    }
    if (remove) repo.unlinkNote(userId, id, pageId)
    else repo.linkNote(userId, id, pageId)
  })
  return detail(userId, id)
}
