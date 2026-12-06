import { randomUUID } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import { normalizeDoc } from '../../content.js'
import type { RichNode } from '../../content.js'
import { allItems } from './service.js'
import { kinds } from './types.js'
import type { Kind, ItemValues } from './types.js'
import { object, kindValue, parentValue, positionValue, validateValues } from './validation.js'
import * as repo from './repository.js'

export function exportCurriculum(userId: string) {
  return allItems(userId).map(({ progress, ...item }) => ({
    ...item,
    ...(item.kind === 'lesson'
      ? {
          content: repo.content(userId, item.id),
          noteIds: repo.notes(userId, item.id).map((note) => note.id)
        }
      : {})
  }))
}
type Prepared = {
  originalId: string
  id: string
  kind: Kind
  parentId: string | null
  position: number
  values: ItemValues
  noteIds: string[]
}
export function prepareCurriculum(
  input: unknown,
  pageIds: Map<string, string>,
  uploadIds: Map<string, string>
): Prepared[] {
  if (!Array.isArray(input) || input.length > 10000)
    throw new AppError('Currículo inválido no backup', 400)
  const ids = new Map<string, string>(),
    records = input.map(object)
  for (const item of records) {
    if (typeof item.id !== 'string' || !item.id || ids.has(item.id))
      throw new AppError('ID duplicado ou inválido no currículo', 400)
    ids.set(item.id, randomUUID())
  }
  const prepared = records.map((item) => {
    const kind = kindValue(item.kind),
      originalParent = parentValue(item.parentId)
    const parentId = originalParent ? ids.get(originalParent) : null
    if (originalParent && !parentId) throw new AppError('Pai ausente no currículo', 400)
    const fields: Record<string, unknown> = {
      title: item.title,
      description: item.description,
      priority: item.priority,
      difficulty: item.difficulty,
      estimatedMinutes: item.estimatedMinutes,
      tags: item.tags
    }
    if (kind === 'topic') {
      fields.status = item.status
      fields.topicType = item.topicType
    }
    if (kind === 'lesson') {
      let doc: RichNode
      try {
        doc = normalizeDoc(item.content)
      } catch {
        throw new AppError('Aula inválida no backup', 400)
      }
      const rewrite = (node: RichNode) => {
        if (node.type === 'image' && typeof node.attrs?.src === 'string') {
          const oldId = node.attrs.src.split('/').at(-1)!,
            newId = uploadIds.get(oldId)
          if (newId) node.attrs.src = `/api/uploads/${newId}`
        }
        if (Array.isArray(node.marks)) {
          for (const mark of node.marks) {
            if (mark.type === 'link' && typeof mark.attrs?.href === 'string') {
              const m = /^#document=([a-z0-9-]{1,100})$/i.exec(mark.attrs.href)
              if (m) {
                const newPageId = pageIds.get(m[1])
                if (newPageId) mark.attrs.href = `#document=${newPageId}`
              }
            }
          }
        }
        node.content?.forEach(rewrite)
      }
      rewrite(doc)
      fields.content = doc
    }
    const values = {
      title: '',
      description: '',
      priority: 'normal',
      difficulty: 'beginner',
      estimatedMinutes: 0,
      tags: [],
      status: 'diagnose',
      topicType: 'topic',
      ...validateValues(fields, kind)
    } as ItemValues
    let noteIds: string[] = []
    if (kind === 'lesson') {
      if (!Array.isArray(item.noteIds) || item.noteIds.length > 1000)
        throw new AppError('Notas vinculadas inválidas', 400)
      noteIds = [
        ...new Set(
          item.noteIds.map((id: unknown) => {
            if (typeof id !== 'string' || !pageIds.has(id))
              throw new AppError('Nota vinculada ausente no backup', 400)
            return pageIds.get(id)!
          })
        )
      ]
    }
    return {
      originalId: item.id as string,
      id: ids.get(item.id as string)!,
      kind,
      parentId: parentId || null,
      position: positionValue(item.position) ?? 0,
      values,
      noteIds
    }
  })
  const byId = new Map(prepared.map((item) => [item.id, item]))
  for (const item of prepared) {
    if (item.kind === 'area') {
      if (item.parentId !== null) throw new AppError('Área inválida no backup', 400)
    } else if (
      !item.parentId ||
      byId.get(item.parentId)?.kind !== kinds[kinds.indexOf(item.kind) - 1]
    )
      throw new AppError('Hierarquia inválida no backup', 400)
  }
  return prepared.sort(
    (a, b) =>
      kinds.indexOf(a.kind) - kinds.indexOf(b.kind) ||
      a.position - b.position ||
      a.id.localeCompare(b.id)
  )
}
// Chamado na mesma transação que restaura páginas e uploads.
export function insertCurriculum(userId: string, items: Prepared[]) {
  if (repo.rows(userId).length + items.length > 10000)
    throw new AppError('O currículo suporta até 10 mil itens por conta', 400)
  const existingRoots = repo.siblings(userId, null).map((item) => item.id)
  for (const item of items) {
    repo.insertItem(userId, item.id, item.kind, item.parentId, item.position, item.values)
    for (const pageId of item.noteIds) repo.linkNote(userId, item.id, pageId)
  }
  repo.setOrder(userId, [
    ...existingRoots,
    ...items.filter((item) => item.kind === 'area').map((item) => item.id)
  ])
}
