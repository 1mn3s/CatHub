import { normalizeDoc } from '../../content.js'
import { AppError } from '../../http/errors.js'
import { kinds, statuses } from './types.js'
import type { Kind, ItemValues } from './types.js'

export function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new AppError('Dados inválidos', 400)
  return input as Record<string, unknown>
}
export function kindValue(input: unknown): Kind {
  if (!kinds.includes(input as Kind)) throw new AppError('Tipo de conteúdo inválido', 400)
  return input as Kind
}
export function parentValue(input: unknown): string | null {
  if (input === null) return null
  if (typeof input !== 'string' || !input || input.length > 100)
    throw new AppError('Destino inválido', 400)
  return input
}
export function positionValue(input: unknown): number | undefined {
  if (input === undefined) return undefined
  if (!Number.isInteger(input) || Number(input) < 0 || Number(input) > 100000)
    throw new AppError('Ordem inválida', 400)
  return Number(input)
}
export function validateValues(
  data: Record<string, unknown>,
  kind: Kind,
  partial = false
): Partial<ItemValues> {
  const allowed = [
    'title',
    'description',
    'priority',
    'difficulty',
    'estimatedMinutes',
    'tags',
    ...(kind === 'topic' ? ['status', 'topicType'] : []),
    ...(kind === 'lesson' ? ['content'] : [])
  ]
  for (const key of Object.keys(data))
    if (!allowed.includes(key)) throw new AppError(`Campo não permitido: ${key}`, 400)
  const next: Partial<ItemValues> = {}
  if ('title' in data || !partial) {
    if (typeof data.title !== 'string' || !data.title.trim() || data.title.trim().length > 160)
      throw new AppError('Título precisa ter de 1 a 160 caracteres', 400)
    next.title = data.title.trim()
  }
  if ('description' in data) {
    if (typeof data.description !== 'string' || data.description.length > 10000)
      throw new AppError('Descrição inválida (máximo 10 mil caracteres)', 400)
    next.description = data.description
  }
  const enums = {
    priority: ['low', 'normal', 'high', 'urgent'],
    difficulty: ['beginner', 'intermediate', 'advanced'],
    status: statuses,
    topicType: ['topic', 'activity']
  }
  for (const key of ['priority', 'difficulty', 'status', 'topicType'] as const)
    if (key in data) {
      if (!(enums[key] as readonly unknown[]).includes(data[key]))
        throw new AppError(`Valor inválido: ${key}`, 400)
      Object.assign(next, { [key]: data[key] })
    }
  if ('estimatedMinutes' in data) {
    if (
      !Number.isInteger(data.estimatedMinutes) ||
      Number(data.estimatedMinutes) < 0 ||
      Number(data.estimatedMinutes) > 600000
    )
      throw new AppError('Carga horária inválida', 400)
    next.estimatedMinutes = Number(data.estimatedMinutes)
  }
  if ('tags' in data) {
    if (
      !Array.isArray(data.tags) ||
      data.tags.length > 16 ||
      data.tags.some((tag) => typeof tag !== 'string' || !tag.trim() || tag.trim().length > 40)
    )
      throw new AppError('Use até 16 tags de 1 a 40 caracteres', 400)
    next.tags = [
      ...new Map(data.tags.map((tag: string) => [tag.trim().toLowerCase(), tag.trim()])).values()
    ]
  }
  if ('content' in data) {
    try {
      next.content = normalizeDoc(data.content)
    } catch {
      throw new AppError('Conteúdo de aula inválido ou maior que 800 KB', 400)
    }
  }
  return next
}
