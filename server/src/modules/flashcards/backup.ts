import { randomUUID } from 'node:crypto'
import { stmt } from '../../persistence/connection.js'
import type { FlashcardRow } from './repository.js'

export function exportFlashcards(userId: string) {
  const rows = stmt(
    'SELECT * FROM flashcards WHERE user_id=? ORDER BY created_at ASC, id ASC'
  ).all(userId) as FlashcardRow[]
  return rows.map((r) => ({
    id: r.id,
    deck: r.deck,
    cardType: r.card_type,
    front: r.front,
    back: r.back,
    pageId: r.page_id,
    curriculumItemId: r.curriculum_item_id,
    easeFactor: r.ease_factor,
    intervalDays: r.interval_days,
    repetitions: r.repetitions,
    lapses: r.lapses,
    dueAt: r.due_at,
    suspended: !!r.suspended,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }))
}

export function importFlashcards(
  userId: string,
  raw: unknown,
  pageIds: Map<string, string>,
  curriculumIds: Map<string, string>
) {
  if (!Array.isArray(raw) || !raw.length) return 0
  const insert = stmt(
    `INSERT INTO flashcards
     (id, user_id, deck, card_type, front, back, page_id, curriculum_item_id,
      ease_factor, interval_days, repetitions, lapses, due_at, suspended, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
  const now = new Date().toISOString()
  let count = 0
  for (const item of raw.slice(0, 10_000)) {
    if (!item || typeof item !== 'object') continue
    const card = item as Record<string, unknown>
    const front = typeof card.front === 'string' ? card.front.trim().slice(0, 8000) : ''
    if (!front) continue
    const cardType = card.cardType === 'cloze' ? 'cloze' : 'basic'
    const back = typeof card.back === 'string' ? card.back.trim().slice(0, 8000) : ''
    if (cardType === 'basic' && !back) continue
    const deck =
      typeof card.deck === 'string' && card.deck.trim() ? card.deck.trim().slice(0, 80) : 'Geral'
    const pageId =
      typeof card.pageId === 'string' ? (pageIds.get(card.pageId) ?? null) : null
    const curriculumItemId =
      typeof card.curriculumItemId === 'string'
        ? (curriculumIds.get(card.curriculumItemId) ?? null)
        : null
    const ease =
      typeof card.easeFactor === 'number' && Number.isFinite(card.easeFactor)
        ? Math.max(1.3, Math.min(5, card.easeFactor))
        : 2.5
    const interval =
      typeof card.intervalDays === 'number' && Number.isInteger(card.intervalDays)
        ? Math.max(0, Math.min(3650, card.intervalDays))
        : 0
    const reps =
      typeof card.repetitions === 'number' && Number.isInteger(card.repetitions)
        ? Math.max(0, Math.min(10000, card.repetitions))
        : 0
    const lapses =
      typeof card.lapses === 'number' && Number.isInteger(card.lapses)
        ? Math.max(0, Math.min(10000, card.lapses))
        : 0
    const dueAt =
      typeof card.dueAt === 'string' && !Number.isNaN(Date.parse(card.dueAt))
        ? card.dueAt
        : now
    const createdAt =
      typeof card.createdAt === 'string' && !Number.isNaN(Date.parse(card.createdAt))
        ? card.createdAt
        : now
    const updatedAt =
      typeof card.updatedAt === 'string' && !Number.isNaN(Date.parse(card.updatedAt))
        ? card.updatedAt
        : now
    insert.run(
      randomUUID(),
      userId,
      deck,
      cardType,
      front,
      back,
      pageId,
      curriculumItemId,
      ease,
      interval,
      reps,
      lapses,
      dueAt,
      card.suspended === true ? 1 : 0,
      createdAt,
      updatedAt
    )
    count++
  }
  return count
}
