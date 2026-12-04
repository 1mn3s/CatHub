import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import type { FinanceCategoryRow } from './types.js'
import { DEFAULT_CATEGORIES } from './validation.js'

export function ensureFinanceDefaultsRepo(userId: string) {
  const catCount = (
    db.prepare('SELECT COUNT(*) AS n FROM finance_categories WHERE user_id = ?').get(userId) as {
      n: number
    }
  ).n
  const now = new Date().toISOString()
  if (catCount === 0) {
    const insertCat = db.prepare(
      `INSERT INTO finance_categories (id, user_id, name, kind, color, icon, is_default, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    )
    db.transaction(() => {
      for (const cat of DEFAULT_CATEGORIES) {
        insertCat.run(randomUUID(), userId, cat.name, cat.kind, cat.color, cat.icon, now)
      }
    })()
  }

  const accCount = (
    db.prepare('SELECT COUNT(*) AS n FROM finance_accounts WHERE user_id = ?').get(userId) as {
      n: number
    }
  ).n
  if (accCount === 0) {
    db.prepare(
      `INSERT INTO finance_accounts
        (id, user_id, name, kind, institution, color, initial_balance_cents, credit_limit_cents, created_at, updated_at)
       VALUES (?, ?, 'Conta Principal', 'checking', 'Banco', '#277966', 0, 0, ?, ?)`
    ).run(randomUUID(), userId, now, now)
  }
}

export function listCategoryRows(userId: string): FinanceCategoryRow[] {
  return db
    .prepare(
      'SELECT id, name, kind, color, icon, is_default FROM finance_categories WHERE user_id = ? ORDER BY kind ASC, name ASC'
    )
    .all(userId) as FinanceCategoryRow[]
}

export function insertCategoryRow(
  id: string,
  userId: string,
  name: string,
  kind: 'income' | 'expense',
  color: string,
  icon: string,
  createdAt: string
) {
  db.prepare(
    `INSERT INTO finance_categories (id, user_id, name, kind, color, icon, is_default, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, userId, name, kind, color, icon, createdAt)
}

export function deleteCategoryRow(categoryId: string, userId: string): boolean {
  const res = db
    .prepare('DELETE FROM finance_categories WHERE id = ? AND user_id = ?')
    .run(categoryId, userId)
  return res.changes > 0
}
