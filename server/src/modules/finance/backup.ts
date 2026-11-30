import { randomUUID } from 'node:crypto'
import { stmt } from '../../persistence/connection.js'

const VALID_ACCOUNT_KINDS = new Set(['checking', 'savings', 'cash', 'investment', 'credit_card'])
const VALID_TX_KINDS = new Set(['income', 'expense', 'transfer'])
const VALID_COLOR = /^#[0-9a-fA-F]{6}$/
const VALID_DATE = /^\d{4}-\d{2}-\d{2}$/
const VALID_MONTH = /^\d{4}-\d{2}$/

type AccountRow = {
  id: string
  name: string
  kind: string
  institution: string
  color: string
  initial_balance_cents: number
  credit_limit_cents: number
  closing_day: number | null
  due_day: number | null
  archived: number
  created_at: string
  updated_at: string
}

type CategoryRow = {
  id: string
  name: string
  kind: string
  color: string
  icon: string
  is_default: number
  created_at: string
}

type TransactionRow = {
  id: string
  kind: string
  account_id: string
  target_account_id: string | null
  category_id: string | null
  description: string
  notes: string
  amount_cents: number
  occurred_on: string
  status: string
  installment_group_id: string | null
  installment_number: number | null
  installment_total: number | null
  recurrence_group_id: string | null
  recurrence_freq: string | null
  tags_json: string
  created_at: string
  updated_at: string
}

type BudgetRow = {
  id: string
  category_id: string
  month: string
  limit_cents: number
  created_at: string
  updated_at: string
}

type GoalRow = {
  id: string
  name: string
  target_cents: number
  current_cents: number
  target_date: string | null
  color: string
  notes: string
  created_at: string
  updated_at: string
}

function safeColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && VALID_COLOR.test(raw.trim()) ? raw.trim() : fallback
}

function safeIso(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && !Number.isNaN(Date.parse(raw)) ? raw : fallback
}

function safeInt(raw: unknown, min: number, max: number, fallback = 0): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback
  return Math.max(min, Math.min(max, Math.round(raw)))
}

function safeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((t): t is string => typeof t === 'string')
    .map((t) => t.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 20)
}

export function exportFinance(userId: string) {
  const accounts = (
    stmt('SELECT * FROM finance_accounts WHERE user_id = ? ORDER BY created_at ASC, id ASC').all(
      userId
    ) as AccountRow[]
  ).map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    institution: r.institution,
    color: r.color,
    initialBalanceCents: r.initial_balance_cents,
    creditLimitCents: r.credit_limit_cents,
    closingDay: r.closing_day,
    dueDay: r.due_day,
    archived: r.archived === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }))

  const categories = (
    stmt('SELECT * FROM finance_categories WHERE user_id = ? ORDER BY created_at ASC, id ASC').all(
      userId
    ) as CategoryRow[]
  ).map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    color: r.color,
    icon: r.icon,
    isDefault: r.is_default === 1,
    createdAt: r.created_at
  }))

  const transactions = (
    stmt(
      'SELECT * FROM finance_transactions WHERE user_id = ? ORDER BY occurred_on ASC, created_at ASC, id ASC'
    ).all(userId) as TransactionRow[]
  ).map((r) => {
    let tags: string[] = []
    try {
      const parsed = JSON.parse(r.tags_json)
      if (Array.isArray(parsed)) tags = safeTags(parsed)
    } catch {
      tags = []
    }
    return {
      id: r.id,
      kind: r.kind,
      accountId: r.account_id,
      targetAccountId: r.target_account_id,
      categoryId: r.category_id,
      description: r.description,
      notes: r.notes,
      amountCents: r.amount_cents,
      occurredOn: r.occurred_on,
      status: r.status,
      installmentGroupId: r.installment_group_id,
      installmentNumber: r.installment_number,
      installmentTotal: r.installment_total,
      recurrenceGroupId: r.recurrence_group_id,
      recurrenceFreq: r.recurrence_freq,
      tags,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }
  })

  const budgets = (
    stmt('SELECT * FROM finance_budgets WHERE user_id = ? ORDER BY month ASC, id ASC').all(
      userId
    ) as BudgetRow[]
  ).map((r) => ({
    id: r.id,
    categoryId: r.category_id,
    month: r.month,
    limitCents: r.limit_cents,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }))

  const goals = (
    stmt('SELECT * FROM finance_goals WHERE user_id = ? ORDER BY created_at ASC, id ASC').all(
      userId
    ) as GoalRow[]
  ).map((r) => ({
    id: r.id,
    name: r.name,
    targetCents: r.target_cents,
    currentCents: r.current_cents,
    targetDate: r.target_date,
    color: r.color,
    notes: r.notes,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }))

  return { accounts, categories, transactions, budgets, goals }
}

export function importFinance(userId: string, raw: unknown) {
  const summary = { accounts: 0, transactions: 0, budgets: 0, goals: 0 }
  if (!raw || typeof raw !== 'object') return summary
  const data = raw as Record<string, unknown>
  const now = new Date().toISOString()

  // 1. Categories (deduplicate by kind + lowercased name against existing categories)
  const existingCats = stmt(
    'SELECT id, kind, name FROM finance_categories WHERE user_id = ?'
  ).all(userId) as Array<{ id: string; kind: string; name: string }>
  const catByKey = new Map<string, string>()
  for (const c of existingCats) {
    catByKey.set(`${c.kind}:${c.name.trim().toLowerCase()}`, c.id)
  }
  const categoryIds = new Map<string, string>()
  const insCat = stmt(
    `INSERT INTO finance_categories (id, user_id, name, kind, color, icon, is_default, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
  if (Array.isArray(data.categories)) {
    for (const item of data.categories.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue
      const c = item as Record<string, unknown>
      const oldId = typeof c.id === 'string' ? c.id : ''
      const name = typeof c.name === 'string' ? c.name.trim().slice(0, 80) : ''
      const kind = c.kind === 'income' ? 'income' : c.kind === 'expense' ? 'expense' : null
      if (!name || !kind) continue
      const key = `${kind}:${name.toLowerCase()}`
      const existingId = catByKey.get(key)
      if (existingId) {
        if (oldId) categoryIds.set(oldId, existingId)
        continue
      }
      const newId = randomUUID()
      insCat.run(
        newId,
        userId,
        name,
        kind,
        safeColor(c.color, '#64748b'),
        typeof c.icon === 'string' && c.icon.trim() ? c.icon.trim().slice(0, 40) : 'tag',
        c.isDefault === true ? 1 : 0,
        safeIso(c.createdAt, now)
      )
      catByKey.set(key, newId)
      if (oldId) categoryIds.set(oldId, newId)
    }
  }

  // 2. Accounts
  const accountIds = new Map<string, string>()
  const insAcc = stmt(
    `INSERT INTO finance_accounts
     (id, user_id, name, kind, institution, color, initial_balance_cents, credit_limit_cents,
      closing_day, due_day, archived, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  if (Array.isArray(data.accounts)) {
    for (const item of data.accounts.slice(0, 200)) {
      if (!item || typeof item !== 'object') continue
      const a = item as Record<string, unknown>
      const oldId = typeof a.id === 'string' ? a.id : ''
      const name = typeof a.name === 'string' ? a.name.trim().slice(0, 100) : ''
      if (!name) continue
      const kind =
        typeof a.kind === 'string' && VALID_ACCOUNT_KINDS.has(a.kind) ? a.kind : 'checking'
      const closingDay =
        typeof a.closingDay === 'number' && Number.isInteger(a.closingDay) && a.closingDay >= 1 && a.closingDay <= 31
          ? a.closingDay
          : null
      const dueDay =
        typeof a.dueDay === 'number' && Number.isInteger(a.dueDay) && a.dueDay >= 1 && a.dueDay <= 31
          ? a.dueDay
          : null
      const newId = randomUUID()
      insAcc.run(
        newId,
        userId,
        name,
        kind,
        typeof a.institution === 'string' ? a.institution.trim().slice(0, 100) : '',
        safeColor(a.color, '#277966'),
        safeInt(a.initialBalanceCents, -1_000_000_000_00, 1_000_000_000_00, 0),
        safeInt(a.creditLimitCents, 0, 1_000_000_000_00, 0),
        closingDay,
        dueDay,
        a.archived === true ? 1 : 0,
        safeIso(a.createdAt, now),
        safeIso(a.updatedAt, now)
      )
      if (oldId) accountIds.set(oldId, newId)
      summary.accounts++
    }
  }

  // 3. Transactions
  const installmentGroups = new Map<string, string>()
  const recurrenceGroups = new Map<string, string>()
  const insTx = stmt(
    `INSERT INTO finance_transactions
     (id, user_id, kind, account_id, target_account_id, category_id, description, notes,
      amount_cents, occurred_on, status, installment_group_id, installment_number, installment_total,
      recurrence_group_id, recurrence_freq, tags_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  if (Array.isArray(data.transactions)) {
    for (const item of data.transactions.slice(0, 20_000)) {
      if (!item || typeof item !== 'object') continue
      const t = item as Record<string, unknown>
      const kind = typeof t.kind === 'string' && VALID_TX_KINDS.has(t.kind) ? t.kind : null
      const accountId = typeof t.accountId === 'string' ? accountIds.get(t.accountId) : undefined
      const description =
        typeof t.description === 'string' ? t.description.trim().slice(0, 200) : ''
      const occurredOn =
        typeof t.occurredOn === 'string' && VALID_DATE.test(t.occurredOn.trim())
          ? t.occurredOn.trim()
          : null
      const amountCents = safeInt(t.amountCents, 0, 1_000_000_000_00, 0)
      if (!kind || !accountId || !description || !occurredOn || amountCents <= 0) continue

      const targetAccountId =
        typeof t.targetAccountId === 'string' ? (accountIds.get(t.targetAccountId) ?? null) : null
      const categoryId =
        typeof t.categoryId === 'string' ? (categoryIds.get(t.categoryId) ?? null) : null
      const status = t.status === 'pending' ? 'pending' : 'paid'

      let installmentGroupId: string | null = null
      if (typeof t.installmentGroupId === 'string' && t.installmentGroupId) {
        installmentGroupId = installmentGroups.get(t.installmentGroupId) ?? randomUUID()
        installmentGroups.set(t.installmentGroupId, installmentGroupId)
      }
      let recurrenceGroupId: string | null = null
      if (typeof t.recurrenceGroupId === 'string' && t.recurrenceGroupId) {
        recurrenceGroupId = recurrenceGroups.get(t.recurrenceGroupId) ?? randomUUID()
        recurrenceGroups.set(t.recurrenceGroupId, recurrenceGroupId)
      }

      insTx.run(
        randomUUID(),
        userId,
        kind,
        accountId,
        targetAccountId,
        categoryId,
        description,
        typeof t.notes === 'string' ? t.notes.slice(0, 2000) : '',
        amountCents,
        occurredOn,
        status,
        installmentGroupId,
        typeof t.installmentNumber === 'number' && Number.isInteger(t.installmentNumber)
          ? Math.max(1, Math.min(120, t.installmentNumber))
          : null,
        typeof t.installmentTotal === 'number' && Number.isInteger(t.installmentTotal)
          ? Math.max(1, Math.min(120, t.installmentTotal))
          : null,
        recurrenceGroupId,
        typeof t.recurrenceFreq === 'string' ? t.recurrenceFreq.slice(0, 24) : null,
        JSON.stringify(safeTags(t.tags)),
        safeIso(t.createdAt, now),
        safeIso(t.updatedAt, now)
      )
      summary.transactions++
    }
  }

  // 4. Budgets
  const upsertBudget = stmt(
    `INSERT INTO finance_budgets (id, user_id, category_id, month, limit_cents, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, category_id, month) DO UPDATE SET
       limit_cents = excluded.limit_cents,
       updated_at = excluded.updated_at`
  )
  if (Array.isArray(data.budgets)) {
    for (const item of data.budgets.slice(0, 2000)) {
      if (!item || typeof item !== 'object') continue
      const b = item as Record<string, unknown>
      const categoryId = typeof b.categoryId === 'string' ? categoryIds.get(b.categoryId) : undefined
      const month =
        typeof b.month === 'string' && VALID_MONTH.test(b.month.trim()) ? b.month.trim() : null
      const limitCents = safeInt(b.limitCents, 0, 1_000_000_000_00, 0)
      if (!categoryId || !month || limitCents <= 0) continue
      upsertBudget.run(
        randomUUID(),
        userId,
        categoryId,
        month,
        limitCents,
        safeIso(b.createdAt, now),
        safeIso(b.updatedAt, now)
      )
      summary.budgets++
    }
  }

  // 5. Goals
  const insGoal = stmt(
    `INSERT INTO finance_goals
     (id, user_id, name, target_cents, current_cents, target_date, color, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  if (Array.isArray(data.goals)) {
    for (const item of data.goals.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue
      const g = item as Record<string, unknown>
      const name = typeof g.name === 'string' ? g.name.trim().slice(0, 120) : ''
      const targetCents = safeInt(g.targetCents, 0, 1_000_000_000_00, 0)
      if (!name || targetCents <= 0) continue
      const targetDate =
        typeof g.targetDate === 'string' && VALID_DATE.test(g.targetDate.trim())
          ? g.targetDate.trim()
          : null
      insGoal.run(
        randomUUID(),
        userId,
        name,
        targetCents,
        safeInt(g.currentCents, 0, 1_000_000_000_00, 0),
        targetDate,
        safeColor(g.color, '#277966'),
        typeof g.notes === 'string' ? g.notes.slice(0, 2000) : '',
        safeIso(g.createdAt, now),
        safeIso(g.updatedAt, now)
      )
      summary.goals++
    }
  }

  return summary
}
