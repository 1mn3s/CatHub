import { AppError } from '../../http/errors.js'
import type { WorkspaceStore } from './files.js'

export const planStatuses = ['planned', 'studying', 'review', 'paused', 'completed'] as const
export type PlanStatus = (typeof planStatuses)[number]
export const planLabels: Record<PlanStatus, string> = {
  planned: 'Planejado',
  studying: 'Estudando',
  review: 'Em revisão',
  paused: 'Em pausa',
  completed: 'Concluído'
}
export type PlannerPresentation = {
  version: 1
  revision: number
  columns: { id: PlanStatus; title: string; visible: boolean }[]
  cards: Record<string, { status: PlanStatus; order: number; dueDate?: string | null }>
}
export const defaultPresentation = (): PlannerPresentation => ({
  version: 1,
  revision: 0,
  columns: planStatuses.map((id) => ({ id, title: planLabels[id], visible: true })),
  cards: {}
})
const invalid = (message = 'Configuração do planejamento inválida'): never => {
  throw new AppError(message, 400)
}
const object = (value: unknown): Record<string, any> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, any>)
    : invalid()
function validate(value: unknown): PlannerPresentation {
  const data = object(value)
  if (
    data.version !== 1 ||
    !Number.isInteger(data.revision) ||
    data.revision < 0 ||
    data.revision > 1e9
  )
    invalid()
  if (
    !Array.isArray(data.columns) ||
    data.columns.length !== planStatuses.length ||
    new Set(data.columns.map((column: any) => column?.id)).size !== planStatuses.length
  )
    invalid()
  for (const raw of data.columns) {
    const column = object(raw)
    if (
      !planStatuses.includes(column.id) ||
      typeof column.title !== 'string' ||
      !column.title.trim() ||
      column.title.length > 50 ||
      typeof column.visible !== 'boolean'
    )
      invalid()
  }
  if (!data.columns.some((column: any) => column.visible))
    invalid('Mantenha ao menos uma coluna visível')
  const isoDate = /^\d{4}-\d{2}-\d{2}$/
  for (const [id, raw] of Object.entries(object(data.cards))) {
    const card = object(raw)
    if (
      !/^[a-zA-Z0-9_-]{1,100}$/.test(id) ||
      !planStatuses.includes(card.status) ||
      !Number.isInteger(card.order) ||
      card.order < 0 ||
      card.order > 10000 ||
      (card.dueDate !== undefined &&
        card.dueDate !== null &&
        (typeof card.dueDate !== 'string' || !isoDate.test(card.dueDate)))
    )
      invalid()
  }
  return data as PlannerPresentation
}
export class PlanningPresentationService {
  constructor(readonly store: WorkspaceStore) {}
  private read() {
    try {
      return validate(this.store.read('planning/presentation.json', defaultPresentation()))
    } catch {
      throw new AppError(
        'Apresentação do planejamento inválida. O arquivo foi preservado; confira o backup .bak.',
        409
      )
    }
  }
  async snapshot() {
    return this.read()
  }
  async update(input: unknown, roots: { id: string; position: number }[]) {
    const data = object(input)
    return this.store.transaction(() => {
      const current = this.read()
      if (data.revision !== current.revision)
        throw new AppError('O planejamento mudou em outra aba. Atualize antes de salvar.', 409)
      const allowed = new Set(roots.map((item) => item.id))
      const cards = Object.fromEntries(
        Object.entries(current.cards).filter(([id]) => allowed.has(id))
      )
      let next: PlannerPresentation = { ...current, cards, revision: current.revision + 1 }
      if (data.action === 'columns') {
        next.columns = data.columns
      } else if (data.action === 'move') {
        if (typeof data.id !== 'string' || !allowed.has(data.id))
          invalid('Planejamento não encontrado nesta conta')
        if (!planStatuses.includes(data.status)) invalid('Status de planejamento inválido')
        const status = data.status as PlanStatus
        const ordered = roots
          .filter((item) => item.id !== data.id && (cards[item.id]?.status || 'planned') === status)
          .sort(
            (a, b) =>
              (cards[a.id]?.order ?? a.position) - (cards[b.id]?.order ?? b.position) ||
              a.id.localeCompare(b.id)
          )
          .map((item) => item.id)
        const before = data.beforeId == null ? ordered.length : ordered.indexOf(data.beforeId)
        if (before < 0) invalid('Destino do cartão inválido')
        ordered.splice(before, 0, data.id)
        ordered.forEach((id, order) => {
          cards[id] = {
            ...(cards[id]?.dueDate ? { dueDate: cards[id].dueDate } : {}),
            status,
            order
          }
        })
      } else if (data.action === 'deadline') {
        if (typeof data.id !== 'string' || !allowed.has(data.id))
          invalid('Planejamento não encontrado nesta conta')
        const rawDue = data.dueDate
        if (rawDue !== null && rawDue !== '' && (typeof rawDue !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rawDue)))
          invalid('Data de prazo inválida (use YYYY-MM-DD)')
        const root = roots.find((r) => r.id === data.id)
        const existing = cards[data.id] || { status: 'planned' as PlanStatus, order: root?.position ?? 0 }
        cards[data.id] = {
          status: existing.status,
          order: existing.order,
          ...(rawDue ? { dueDate: rawDue } : {})
        }
      } else invalid('Operação de planejamento inválida')
      next = validate(next)
      this.store.write('planning/presentation.json', next)
      return next
    })
  }
}
