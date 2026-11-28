import { randomUUID } from 'node:crypto'
import { db, stmt } from '../../persistence/connection.js'
import { previewIntervals } from './sm2.js'

export type FlashcardRow = {
  id: string
  user_id: string
  deck: string
  card_type: 'basic' | 'cloze'
  front: string
  back: string
  page_id: string | null
  curriculum_item_id: string | null
  ease_factor: number
  interval_days: number
  repetitions: number
  lapses: number
  due_at: string
  suspended: number
  created_at: string
  updated_at: string
}

export type FlashcardDTO = {
  id: string
  deck: string
  cardType: 'basic' | 'cloze'
  front: string
  back: string
  pageId: string | null
  curriculumItemId: string | null
  easeFactor: number
  intervalDays: number
  repetitions: number
  lapses: number
  dueAt: string
  suspended: boolean
  createdAt: string
  updatedAt: string
  previews: Record<1 | 2 | 3 | 4, string>
}

export function toDto(row: FlashcardRow, nowMs = Date.now()): FlashcardDTO {
  return {
    id: row.id,
    deck: row.deck,
    cardType: row.card_type === 'cloze' ? 'cloze' : 'basic',
    front: row.front,
    back: row.back,
    pageId: row.page_id,
    curriculumItemId: row.curriculum_item_id,
    easeFactor: row.ease_factor,
    intervalDays: row.interval_days,
    repetitions: row.repetitions,
    lapses: row.lapses,
    dueAt: row.due_at,
    suspended: !!row.suspended,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    previews: previewIntervals(
      {
        easeFactor: row.ease_factor,
        intervalDays: row.interval_days,
        repetitions: row.repetitions,
        lapses: row.lapses
      },
      nowMs
    )
  }
}

export const getCard = (id: string, userId: string) =>
  stmt('SELECT * FROM flashcards WHERE id=? AND user_id=?').get(id, userId) as
    | FlashcardRow
    | undefined

export function listCards(
  userId: string,
  filters: { deck?: string; pageId?: string; dueOnly?: boolean; q?: string; nowIso?: string }
) {
  const clauses = ['user_id = ?']
  const params: unknown[] = [userId]
  if (filters.deck) {
    clauses.push('deck = ?')
    params.push(filters.deck)
  }
  if (filters.pageId) {
    clauses.push('page_id = ?')
    params.push(filters.pageId)
  }
  if (filters.dueOnly) {
    clauses.push('suspended = 0 AND due_at <= ?')
    params.push(filters.nowIso || new Date().toISOString())
  }
  if (filters.q) {
    const like = `%${filters.q.toLowerCase()}%`
    clauses.push('(lower(front) LIKE ? OR lower(back) LIKE ? OR lower(deck) LIKE ?)')
    params.push(like, like, like)
  }
  const sql = `SELECT * FROM flashcards WHERE ${clauses.join(' AND ')} ORDER BY due_at ASC, created_at DESC LIMIT 500`
  return db.prepare(sql).all(...params) as FlashcardRow[]
}

export function insertCard(data: {
  userId: string
  deck: string
  cardType: 'basic' | 'cloze'
  front: string
  back: string
  pageId: string | null
  curriculumItemId: string | null
}) {
  const id = randomUUID()
  const now = new Date().toISOString()
  stmt(
    `INSERT INTO flashcards
     (id, user_id, deck, card_type, front, back, page_id, curriculum_item_id, due_at, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    id,
    data.userId,
    data.deck,
    data.cardType,
    data.front,
    data.back,
    data.pageId,
    data.curriculumItemId,
    now,
    now,
    now
  )
  return getCard(id, data.userId)!
}

export function updateCardRow(row: FlashcardRow) {
  stmt(
    `UPDATE flashcards
     SET deck=?, card_type=?, front=?, back=?, page_id=?, curriculum_item_id=?,
         ease_factor=?, interval_days=?, repetitions=?, lapses=?, due_at=?, suspended=?, updated_at=?
     WHERE id=? AND user_id=?`
  ).run(
    row.deck,
    row.card_type,
    row.front,
    row.back,
    row.page_id,
    row.curriculum_item_id,
    row.ease_factor,
    row.interval_days,
    row.repetitions,
    row.lapses,
    row.due_at,
    row.suspended,
    row.updated_at,
    row.id,
    row.user_id
  )
}

export function recordReview(entry: {
  cardId: string
  userId: string
  rating: number
  previousInterval: number
  nextInterval: number
  reviewedAt: string
}) {
  stmt(
    `INSERT INTO flashcard_reviews (id, card_id, user_id, rating, previous_interval, next_interval, reviewed_at)
     VALUES (?,?,?,?,?,?,?)`
  ).run(
    randomUUID(),
    entry.cardId,
    entry.userId,
    entry.rating,
    entry.previousInterval,
    entry.nextInterval,
    entry.reviewedAt
  )
}

export function deleteCardRow(id: string, userId: string) {
  return stmt('DELETE FROM flashcards WHERE id=? AND user_id=?').run(id, userId).changes > 0
}

export function getStats(userId: string, nowIso = new Date().toISOString()) {
  const dayStart = nowIso.slice(0, 10) + 'T00:00:00.000Z'
  const total = (
    stmt('SELECT COUNT(*) n FROM flashcards WHERE user_id=?').get(userId) as { n: number }
  ).n
  const due = (
    stmt('SELECT COUNT(*) n FROM flashcards WHERE user_id=? AND suspended=0 AND due_at<=?').get(
      userId,
      nowIso
    ) as { n: number }
  ).n
  const reviewedToday = (
    stmt('SELECT COUNT(*) n FROM flashcard_reviews WHERE user_id=? AND reviewed_at>=?').get(
      userId,
      dayStart
    ) as { n: number }
  ).n
  const decks = stmt(
    `SELECT deck,
            COUNT(*) AS total,
            SUM(CASE WHEN suspended=0 AND due_at<=? THEN 1 ELSE 0 END) AS due
     FROM flashcards WHERE user_id=? GROUP BY deck ORDER BY deck ASC`
  ).all(nowIso, userId) as Array<{ deck: string; total: number; due: number }>
  return { total, due, reviewedToday, decks }
}
