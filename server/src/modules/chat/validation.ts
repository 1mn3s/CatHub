import { AppError } from '../../http/errors.js'
import { settingsInput, requestId } from '../ai/validation.js'
import type { ChatSettings, GenerationInput, PageQuery } from './types.js'

export function object(input: unknown, keys: string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new AppError('Expected a JSON object', 400)
  const data = input as Record<string, unknown>
  if (Object.keys(data).some((key) => !keys.includes(key)))
    throw new AppError('Unknown field', 400)
  return data
}
export function identifier(value: unknown) { return requestId(value) }
export function text(value: unknown, max: number, name: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0'))
    throw new AppError(`Invalid ${name} (1–${max} characters)`, 400)
  return value
}
export function model(value: unknown) {
  if (typeof value !== 'string' || value.length > 160 ||
      (value !== '' && !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/.test(value)) ||
      value.includes('://') || value.includes('..') || /cloud/i.test(value))
    throw new AppError('Invalid local model', 400)
  return value
}
export function settings(input: unknown): ChatSettings {
  const data = object(input, ['mode', 'endpoint', 'model', 'consent', 'persistenceEnabled'])
  if (typeof data.persistenceEnabled !== 'boolean')
    throw new AppError('persistenceEnabled must be explicit', 400)
  const validated = settingsInput({ mode: data.mode, endpoint: data.endpoint, model: data.model,
    consent: data.consent, historyEnabled: false })
  return { mode: validated.mode as ChatSettings['mode'], endpoint: validated.endpoint,
    model: validated.model, consent: validated.consent, persistenceEnabled: data.persistenceEnabled }
}
export function create(input: unknown) {
  const data = object(input, ['title', 'model', 'storage'])
  if (data.storage !== undefined && data.storage !== 'temporary' && data.storage !== 'persistent')
    throw new AppError('Invalid storage', 400)
  return { title: data.title === undefined ? 'New conversation' : text(data.title, 160, 'title').trim(),
    model: data.model === undefined ? undefined : model(data.model),
    storage: (data.storage ?? 'temporary') as 'temporary' | 'persistent' }
}
export function patch(input: unknown) {
  const data = object(input, ['title', 'model', 'archived'])
  if (!Object.keys(data).length) throw new AppError('Empty update', 400)
  const result: { title?: string; model?: string; archived?: boolean } = {}
  if (data.title !== undefined) result.title = text(data.title, 160, 'title').trim()
  if (data.model !== undefined) result.model = model(data.model)
  if (data.archived !== undefined) {
    if (typeof data.archived !== 'boolean') throw new AppError('Invalid archived', 400)
    result.archived = data.archived
  }
  return result
}
export function message(input: unknown) {
  const data = object(input, ['content'])
  return text(data.content, 4000, 'content')
}
export function generation(input: unknown, regenerate = false): GenerationInput {
  const data = object(input, regenerate ? ['requestId', 'consent', 'sourceApproval'] : ['requestId', 'consent', 'content', 'sourceApproval'])
  if (data.consent !== true) throw new AppError('Explicit send consent required', 400)
  return { requestId: requestId(data.requestId), consent: true,
    ...(data.sourceApproval===undefined?{}:{sourceApproval:text(data.sourceApproval,10000,'source approval')}),
    ...(data.content === undefined ? {} : { content: text(data.content, 4000, 'content') }) }
}
export function pagination(query: Record<string, string>, search = true): PageQuery {
  const keys = search ? ['limit', 'offset', 'q', 'archived'] : ['limit', 'offset']
  if (Object.keys(query).some((key) => !keys.includes(key)))
    throw new AppError('Unknown query parameter', 400)
  function integer(value: string | undefined, fallback: number, min: number, max: number) {
    if (value === undefined) return fallback
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
      throw new AppError('Invalid pagination', 400)
    return Number(value)
  }
  if (query.q !== undefined && (query.q.length > 200 || query.q.includes('\0')))
    throw new AppError('Search exceeds 200 characters', 400)
  if (query.archived !== undefined && !['all', 'true', 'false'].includes(query.archived))
    throw new AppError('Invalid archive filter', 400)
  return { limit: integer(query.limit, 30, 1, 100), offset: integer(query.offset, 0, 0, 1000000),
    q: query.q ?? '', archived: (query.archived ?? 'false') as PageQuery['archived'] }
}
