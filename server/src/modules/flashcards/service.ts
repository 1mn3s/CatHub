import { AppError } from '../../http/errors.js'
import { db } from '../../persistence/connection.js'
import { pageExists } from '../library/repository.js'
import * as repo from './repository.js'
import { scheduleReview } from './sm2.js'
import type { ReviewRating } from './sm2.js'

const asObject = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new AppError('Dados de flashcard inválidos', 400)
  return value as Record<string, unknown>
}

const cleanDeck = (value: unknown) => {
  const s = typeof value === 'string' ? value.trim().slice(0, 80) : ''
  return s || 'Geral'
}

const cleanText = (value: unknown, field: string, required = true) => {
  const s = typeof value === 'string' ? value.trim().slice(0, 8000) : ''
  if (required && !s) throw new AppError(`${field} obrigatório`, 400)
  return s
}

export function listFlashcards(
  userId: string,
  query: { deck?: string; pageId?: string; dueOnly?: boolean; q?: string }
) {
  const nowMs = Date.now()
  return repo
    .listCards(userId, { ...query, nowIso: new Date(nowMs).toISOString() })
    .map((row) => repo.toDto(row, nowMs))
}

export function flashcardStats(userId: string) {
  return repo.getStats(userId)
}

export function createFlashcard(userId: string, input: unknown) {
  const data = asObject(input)
  const cardType = data.cardType === 'cloze' ? 'cloze' : 'basic'
  const front = cleanText(data.front, 'Frente')
  const back = cleanText(data.back, 'Verso', cardType === 'basic')
  const deck = cleanDeck(data.deck)
  const pageId = typeof data.pageId === 'string' && data.pageId.trim() ? data.pageId.trim() : null
  if (pageId && !pageExists(pageId, userId)) throw new AppError('Página vinculada não encontrada', 400)
  const curriculumItemId =
    typeof data.curriculumItemId === 'string' && data.curriculumItemId.trim()
      ? data.curriculumItemId.trim()
      : null
  const created = repo.insertCard({
    userId,
    deck,
    cardType,
    front,
    back,
    pageId,
    curriculumItemId
  })
  return repo.toDto(created)
}

export function createFlashcardsBatch(userId: string, input: unknown) {
  const data = asObject(input)
  if (!Array.isArray(data.cards) || !data.cards.length) {
    throw new AppError('Envie ao menos um flashcard para importar', 400)
  }
  if (data.cards.length > 500) {
    throw new AppError('Limite de 500 flashcards por importação', 400)
  }
  const skipDuplicates = data.skipDuplicates === true
  const existingKeys = new Set<string>()
  if (skipDuplicates) {
    for (const row of repo.listCards(userId, {})) {
      existingKeys.add(`${row.deck.toLowerCase()}::${row.front.trim().toLowerCase()}`)
    }
  }

  const normalizedItems = data.cards.map((raw, index) => {
    const item = asObject(raw)
    const cardType: 'basic' | 'cloze' = item.cardType === 'cloze' ? 'cloze' : 'basic'
    const front = cleanText(item.front, `Frente (cartão ${index + 1})`)
    const back = cleanText(item.back, `Verso (cartão ${index + 1})`, cardType === 'basic')
    const deck = cleanDeck(item.deck)
    const pageId =
      typeof item.pageId === 'string' && item.pageId.trim() ? item.pageId.trim() : null
    if (pageId && !pageExists(pageId, userId)) {
      throw new AppError('Página vinculada não encontrada', 400)
    }
    return { deck, cardType, front, back, pageId }
  })

  const createdCards: repo.FlashcardDTO[] = []
  let skipped = 0
  db.transaction(() => {
    for (const item of normalizedItems) {
      const key = `${item.deck.toLowerCase()}::${item.front.toLowerCase()}`
      if (skipDuplicates && existingKeys.has(key)) {
        skipped++
        continue
      }
      existingKeys.add(key)
      const row = repo.insertCard({
        userId,
        deck: item.deck,
        cardType: item.cardType,
        front: item.front,
        back: item.back,
        pageId: item.pageId,
        curriculumItemId: null
      })
      createdCards.push(repo.toDto(row))
    }
  })()

  return { created: createdCards.length, skipped, cards: createdCards }
}

export function updateFlashcard(id: string, userId: string, input: unknown) {
  const existing = repo.getCard(id, userId)
  if (!existing) throw new AppError('Flashcard não encontrado', 404)
  const data = asObject(input)
  const cardType =
    'cardType' in data ? (data.cardType === 'cloze' ? 'cloze' : 'basic') : existing.card_type
  const front = 'front' in data ? cleanText(data.front, 'Frente') : existing.front
  const back =
    'back' in data ? cleanText(data.back, 'Verso', cardType === 'basic') : existing.back
  const deck = 'deck' in data ? cleanDeck(data.deck) : existing.deck
  const suspended =
    'suspended' in data ? (data.suspended === true ? 1 : 0) : existing.suspended
  let pageId = existing.page_id
  if ('pageId' in data) {
    pageId = typeof data.pageId === 'string' && data.pageId.trim() ? data.pageId.trim() : null
    if (pageId && !pageExists(pageId, userId))
      throw new AppError('Página vinculada não encontrada', 400)
  }
  const updated: repo.FlashcardRow = {
    ...existing,
    deck,
    card_type: cardType,
    front,
    back,
    page_id: pageId,
    suspended,
    updated_at: new Date().toISOString()
  }
  repo.updateCardRow(updated)
  return repo.toDto(updated)
}

export function reviewFlashcard(id: string, userId: string, input: unknown) {
  const existing = repo.getCard(id, userId)
  if (!existing) throw new AppError('Flashcard não encontrado', 404)
  const data = asObject(input)
  const rating = Number(data.rating)
  if (![1, 2, 3, 4].includes(rating)) throw new AppError('Avaliação deve ser de 1 a 4', 400)
  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()
  const next = scheduleReview(
    {
      easeFactor: existing.ease_factor,
      intervalDays: existing.interval_days,
      repetitions: existing.repetitions,
      lapses: existing.lapses
    },
    rating as ReviewRating,
    nowMs
  )
  const updated: repo.FlashcardRow = {
    ...existing,
    ease_factor: next.easeFactor,
    interval_days: next.intervalDays,
    repetitions: next.repetitions,
    lapses: next.lapses,
    due_at: next.dueAt,
    updated_at: nowIso
  }
  db.transaction(() => {
    repo.updateCardRow(updated)
    repo.recordReview({
      cardId: existing.id,
      userId,
      rating,
      previousInterval: existing.interval_days,
      nextInterval: next.intervalDays,
      reviewedAt: nowIso
    })
  })()
  return { card: repo.toDto(updated, nowMs), nextLabel: next.previewLabel }
}

export function deleteFlashcard(id: string, userId: string) {
  if (!repo.deleteCardRow(id, userId)) throw new AppError('Flashcard não encontrado', 404)
  return { ok: true }
}
