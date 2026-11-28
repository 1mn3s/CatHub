import { AppError } from '../../http/errors.js'
import { pageExists } from '../library/repository.js'
import * as repo from './repository.js'

const asObject = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new AppError('Dados de documento inválidos', 400)
  return value as Record<string, unknown>
}

export function listKnowledgeDocuments(userId: string, query?: string) {
  return repo.listOrSearchDocuments(userId, query || '')
}

export function getKnowledgeDocument(id: string, userId: string) {
  const doc = repo.getDocumentDetail(id, userId)
  if (!doc) throw new AppError('Documento indexado não encontrado', 404)
  return doc
}

export function saveKnowledgeDocument(userId: string, input: unknown) {
  const data = asObject(input)
  const rawKind = String(data.kind || 'pdf')
  const kind: 'pdf' | 'image' | 'book' =
    rawKind === 'image' ? 'image' : rawKind === 'book' ? 'book' : 'pdf'
  const title = typeof data.title === 'string' ? data.title.trim().slice(0, 180) : ''
  if (!title) throw new AppError('Título do documento é obrigatório', 400)
  const extractedText =
    typeof data.extractedText === 'string' ? data.extractedText.trim().slice(0, 500_000) : ''
  if (!extractedText) throw new AppError('Texto extraído não pode estar vazio', 400)
  const description =
    typeof data.description === 'string' ? data.description.trim().slice(0, 500) : ''
  const rawOrigin = String(data.textOrigin || 'ocr-local')
  const textOrigin: 'pdf-text' | 'ocr-local' | 'ai-vision' =
    rawOrigin === 'pdf-text'
      ? 'pdf-text'
      : rawOrigin === 'ai-vision'
        ? 'ai-vision'
        : 'ocr-local'
  const rawUrl = typeof data.assetUrl === 'string' ? data.assetUrl.trim() : ''
  const assetUrl =
    /^\/api\/workspace\/assets\/[a-z0-9-]{1,100}$/i.test(rawUrl) ||
    /^\/api\/uploads\/[0-9a-f-]{36}$/i.test(rawUrl)
      ? rawUrl
      : ''
  const pageId = typeof data.pageId === 'string' && data.pageId.trim() ? data.pageId.trim() : null
  if (pageId && !pageExists(pageId, userId)) throw new AppError('Página vinculada inválida', 400)

  return repo.upsertDocument({
    userId,
    kind,
    title,
    description,
    assetUrl,
    extractedText,
    textOrigin,
    pageId
  })
}

export function removeKnowledgeDocument(id: string, userId: string) {
  if (!repo.deleteDocumentRow(id, userId))
    throw new AppError('Documento indexado não encontrado', 404)
  return { ok: true }
}
