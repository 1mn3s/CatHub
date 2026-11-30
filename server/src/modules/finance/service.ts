import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'

export type FinanceAccountKind = 'checking' | 'savings' | 'cash' | 'investment' | 'credit_card'
export type FinanceTxKind = 'income' | 'expense' | 'transfer'
export type FinanceTxStatus = 'paid' | 'pending'

export type FinanceAccount = {
  id: string
  name: string
  kind: FinanceAccountKind
  institution: string
  color: string
  initialBalanceCents: number
  currentBalanceCents: number
  creditLimitCents: number
  monthInvoiceCents: number
  closingDay: number | null
  dueDay: number | null
  archived: boolean
  createdAt: string
}

export type FinanceCategory = {
  id: string
  name: string
  kind: 'income' | 'expense'
  color: string
  icon: string
  isDefault: boolean
}

export type FinanceTransaction = {
  id: string
  kind: FinanceTxKind
  accountId: string
  accountName: string
  targetAccountId: string | null
  targetAccountName: string | null
  categoryId: string | null
  categoryName: string | null
  categoryColor: string | null
  description: string
  notes: string
  amountCents: number
  occurredOn: string
  status: FinanceTxStatus
  installmentGroupId: string | null
  installmentNumber: number | null
  installmentTotal: number | null
  recurrenceGroupId: string | null
  recurrenceFreq: string | null
  tags: string[]
  createdAt: string
}

export type FinanceBudget = {
  id: string
  categoryId: string
  categoryName: string
  categoryColor: string
  month: string
  limitCents: number
  spentCents: number
  percentUsed: number
}

export type FinanceGoal = {
  id: string
  name: string
  targetCents: number
  currentCents: number
  percentComplete: number
  targetDate: string | null
  color: string
  notes: string
  createdAt: string
}

const VALID_ACCOUNT_KINDS = new Set<FinanceAccountKind>([
  'checking',
  'savings',
  'cash',
  'investment',
  'credit_card'
])
const VALID_COLOR = /^#[0-9a-fA-F]{6}$/
const VALID_DATE = /^\d{4}-\d{2}-\d{2}$/
const VALID_MONTH = /^\d{4}-\d{2}$/

const DEFAULT_CATEGORIES: Array<{ name: string; kind: 'income' | 'expense'; color: string; icon: string }> = [
  { name: 'Salário', kind: 'income', color: '#10b981', icon: 'briefcase' },
  { name: 'Freelance & Extras', kind: 'income', color: '#14b8a6', icon: 'sparkles' },
  { name: 'Investimentos', kind: 'income', color: '#06b6d4', icon: 'trending-up' },
  { name: 'Outros ganhos', kind: 'income', color: '#3b82f6', icon: 'plus-circle' },
  { name: 'Moradia', kind: 'expense', color: '#6366f1', icon: 'home' },
  { name: 'Alimentação', kind: 'expense', color: '#f59e0b', icon: 'utensils' },
  { name: 'Transporte', kind: 'expense', color: '#3b82f6', icon: 'car' },
  { name: 'Saúde', kind: 'expense', color: '#ef4444', icon: 'heart' },
  { name: 'Educação & Estudos', kind: 'expense', color: '#8b5cf6', icon: 'graduation-cap' },
  { name: 'Assinaturas & Software', kind: 'expense', color: '#ec4899', icon: 'repeat' },
  { name: 'Lazer', kind: 'expense', color: '#f97316', icon: 'gamepad' },
  { name: 'Compras', kind: 'expense', color: '#0ea5e9', icon: 'shopping-bag' },
  { name: 'Contas & Serviços', kind: 'expense', color: '#64748b', icon: 'zap' },
  { name: 'Outros gastos', kind: 'expense', color: '#94a3b8', icon: 'tag' }
]

function currentMonthIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function normalizeMonth(raw?: string): string {
  if (raw) {
    const month = raw.trim()
    if (!VALID_MONTH.test(month) || Number(month.slice(5)) < 1 || Number(month.slice(5)) > 12) {
      throw new AppError('Mês inválido (use AAAA-MM).', 400)
    }
    return month
  }
  return currentMonthIso()
}

function parseDate(raw: unknown): string {
  const date = typeof raw === 'string' ? raw.trim() : ''
  const parsed = new Date(`${date}T00:00:00.000Z`)
  if (!VALID_DATE.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new AppError('Data inválida (use uma data existente no formato AAAA-MM-DD).', 400)
  }
  return date
}

function addMonthsToDate(isoDate: string, monthsToAdd: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const targetMonthIndex = m - 1 + monthsToAdd
  const targetYear = y + Math.floor(targetMonthIndex / 12)
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  const clampedDay = Math.min(d, lastDay)
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const idx = m - 1 + delta
  const yr = y + Math.floor(idx / 12)
  const mo = ((idx % 12) + 12) % 12
  return `${yr}-${String(mo + 1).padStart(2, '0')}`
}

function parseCents(raw: unknown, allowZero = false): number {
  const num = Number(raw)
  if (!Number.isFinite(num)) throw new AppError('Valor numérico inválido.', 400)
  const cents = Math.round(num)
  if (!Number.isSafeInteger(cents)) throw new AppError('Valor numérico fora do limite permitido.', 400)
  if (allowZero ? cents < 0 : cents <= 0) {
    throw new AppError(
      allowZero ? 'Valor não pode ser negativo.' : 'Informe um valor maior que zero.',
      400
    )
  }
  return cents
}

export function ensureFinanceDefaults(userId: string) {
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

export function listCategories(userId: string): FinanceCategory[] {
  ensureFinanceDefaults(userId)
  const rows = db
    .prepare(
      'SELECT id, name, kind, color, icon, is_default FROM finance_categories WHERE user_id = ? ORDER BY kind ASC, name ASC'
    )
    .all(userId) as Array<{
    id: string
    name: string
    kind: 'income' | 'expense'
    color: string
    icon: string
    is_default: number
  }>
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    color: r.color,
    icon: r.icon,
    isDefault: r.is_default === 1
  }))
}

export function createCategory(userId: string, rawBody: unknown): FinanceCategory {
  ensureFinanceDefaults(userId)
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const name = String(body.name ?? '').trim()
  if (!name) throw new AppError('Informe o nome da categoria.', 400)
  const kind = body.kind === 'income' ? 'income' : 'expense'
  const rawColor = String(body.color ?? '#6366f1').trim()
  const color = VALID_COLOR.test(rawColor) ? rawColor : '#6366f1'
  const icon = String(body.icon ?? 'tag').trim().slice(0, 32) || 'tag'
  const id = randomUUID()
  const now = new Date().toISOString()

  db.prepare(
    `INSERT INTO finance_categories (id, user_id, name, kind, color, icon, is_default, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, userId, name.slice(0, 60), kind, color, icon, now)

  return { id, name: name.slice(0, 60), kind, color, icon, isDefault: false }
}

export function deleteCategory(userId: string, categoryId: string) {
  const res = db
    .prepare('DELETE FROM finance_categories WHERE id = ? AND user_id = ?')
    .run(categoryId, userId)
  if (res.changes === 0) throw new AppError('Categoria não encontrada.', 404)
  return { ok: true }
}

export function listAccounts(userId: string, month?: string): FinanceAccount[] {
  ensureFinanceDefaults(userId)
  const targetMonth = normalizeMonth(month)
  const monthPrefix = `${targetMonth}-%`

  const rows = db
    .prepare(
      'SELECT * FROM finance_accounts WHERE user_id = ? AND archived = 0 ORDER BY created_at ASC'
    )
    .all(userId) as Array<{
    id: string
    name: string
    kind: FinanceAccountKind
    institution: string
    color: string
    initial_balance_cents: number
    credit_limit_cents: number
    closing_day: number | null
    due_day: number | null
    archived: number
    created_at: string
  }>

  const paidDeltas = db
    .prepare(
      `SELECT account_id,
         SUM(CASE WHEN kind = 'income' THEN amount_cents ELSE 0 END) AS inc,
         SUM(CASE WHEN kind = 'expense' THEN amount_cents ELSE 0 END) AS exp,
         SUM(CASE WHEN kind = 'transfer' THEN amount_cents ELSE 0 END) AS tout
       FROM finance_transactions
       WHERE user_id = ? AND status = 'paid'
       GROUP BY account_id`
    )
    .all(userId) as Array<{ account_id: string; inc: number; exp: number; tout: number }>

  const incomingTransfers = db
    .prepare(
      `SELECT target_account_id AS account_id, SUM(amount_cents) AS tin
       FROM finance_transactions
       WHERE user_id = ? AND status = 'paid' AND kind = 'transfer' AND target_account_id IS NOT NULL
       GROUP BY target_account_id`
    )
    .all(userId) as Array<{ account_id: string; tin: number }>

  const monthCardSpend = db
    .prepare(
      `SELECT account_id, SUM(amount_cents) AS spent
       FROM finance_transactions
       WHERE user_id = ? AND kind = 'expense' AND occurred_on LIKE ?
       GROUP BY account_id`
    )
    .all(userId, monthPrefix) as Array<{ account_id: string; spent: number }>

  const deltaMap = new Map(paidDeltas.map((d) => [d.account_id, d]))
  const inMap = new Map(incomingTransfers.map((d) => [d.account_id, d.tin]))
  const invoiceMap = new Map(monthCardSpend.map((d) => [d.account_id, d.spent]))

  return rows.map((row) => {
    const d = deltaMap.get(row.id)
    const tin = inMap.get(row.id) ?? 0
    const computed =
      row.initial_balance_cents + (d?.inc ?? 0) - (d?.exp ?? 0) - (d?.tout ?? 0) + tin
    return {
      id: row.id,
      name: row.name,
      kind: VALID_ACCOUNT_KINDS.has(row.kind) ? row.kind : 'checking',
      institution: row.institution,
      color: row.color,
      initialBalanceCents: row.initial_balance_cents,
      currentBalanceCents: computed,
      creditLimitCents: row.credit_limit_cents,
      monthInvoiceCents: row.kind === 'credit_card' ? invoiceMap.get(row.id) ?? 0 : 0,
      closingDay: row.closing_day,
      dueDay: row.due_day,
      archived: row.archived === 1,
      createdAt: row.created_at
    }
  })
}

export function createAccount(userId: string, rawBody: unknown): FinanceAccount {
  ensureFinanceDefaults(userId)
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const name = String(body.name ?? '').trim()
  if (!name) throw new AppError('Informe o nome da conta ou cartão.', 400)
  const kind = VALID_ACCOUNT_KINDS.has(body.kind as FinanceAccountKind)
    ? (body.kind as FinanceAccountKind)
    : 'checking'
  const institution = String(body.institution ?? '').trim().slice(0, 60)
  const rawColor = String(body.color ?? '#277966').trim()
  const color = VALID_COLOR.test(rawColor) ? rawColor : '#277966'
  const initialBalanceCents =
    kind === 'credit_card' ? 0 : Math.round(Number(body.initialBalanceCents ?? 0) || 0)
  const creditLimitCents =
    kind === 'credit_card' ? parseCents(body.creditLimitCents ?? 0, true) : 0
  const closingDay =
    kind === 'credit_card' && body.closingDay
      ? Math.min(31, Math.max(1, Math.round(Number(body.closingDay))))
      : null
  const dueDay =
    kind === 'credit_card' && body.dueDay
      ? Math.min(31, Math.max(1, Math.round(Number(body.dueDay))))
      : null

  const id = randomUUID()
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO finance_accounts
      (id, user_id, name, kind, institution, color, initial_balance_cents, credit_limit_cents, closing_day, due_day, archived, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    id,
    userId,
    name.slice(0, 60),
    kind,
    institution,
    color,
    initialBalanceCents,
    creditLimitCents,
    closingDay,
    dueDay,
    now,
    now
  )

  return listAccounts(userId).find((a) => a.id === id)!
}

export function updateAccount(userId: string, accountId: string, rawBody: unknown): FinanceAccount {
  const existing = db
    .prepare('SELECT * FROM finance_accounts WHERE id = ? AND user_id = ?')
    .get(accountId, userId) as
    | {
        id: string
        name: string
        kind: FinanceAccountKind
        institution: string
        color: string
        initial_balance_cents: number
        credit_limit_cents: number
        closing_day: number | null
        due_day: number | null
      }
    | undefined
  if (!existing) throw new AppError('Conta não encontrada.', 404)

  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const name =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, 60)
      : existing.name
  const institution =
    typeof body.institution === 'string' ? body.institution.trim().slice(0, 60) : existing.institution
  const color =
    typeof body.color === 'string' && VALID_COLOR.test(body.color.trim())
      ? body.color.trim()
      : existing.color
  const initialBalanceCents =
    body.initialBalanceCents !== undefined
      ? Math.round(Number(body.initialBalanceCents) || 0)
      : existing.initial_balance_cents
  const creditLimitCents =
    body.creditLimitCents !== undefined
      ? parseCents(body.creditLimitCents, true)
      : existing.credit_limit_cents
  const closingDay =
    body.closingDay !== undefined
      ? body.closingDay
        ? Math.min(31, Math.max(1, Math.round(Number(body.closingDay))))
        : null
      : existing.closing_day
  const dueDay =
    body.dueDay !== undefined
      ? body.dueDay
        ? Math.min(31, Math.max(1, Math.round(Number(body.dueDay))))
        : null
      : existing.due_day

  db.prepare(
    `UPDATE finance_accounts
     SET name = ?, institution = ?, color = ?, initial_balance_cents = ?, credit_limit_cents = ?, closing_day = ?, due_day = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    name,
    institution,
    color,
    initialBalanceCents,
    creditLimitCents,
    closingDay,
    dueDay,
    new Date().toISOString(),
    accountId,
    userId
  )

  return listAccounts(userId).find((a) => a.id === accountId)!
}

export function deleteAccount(userId: string, accountId: string) {
  const res = db
    .prepare('DELETE FROM finance_accounts WHERE id = ? AND user_id = ?')
    .run(accountId, userId)
  if (res.changes === 0) throw new AppError('Conta não encontrada.', 404)
  return { ok: true }
}

type TxJoinRow = {
  id: string
  kind: FinanceTxKind
  account_id: string
  account_name: string
  target_account_id: string | null
  target_account_name: string | null
  category_id: string | null
  category_name: string | null
  category_color: string | null
  description: string
  notes: string
  amount_cents: number
  occurred_on: string
  status: FinanceTxStatus
  installment_group_id: string | null
  installment_number: number | null
  installment_total: number | null
  recurrence_group_id: string | null
  recurrence_freq: string | null
  tags_json: string
  created_at: string
}

function mapTx(r: TxJoinRow): FinanceTransaction {
  let tags: string[] = []
  try {
    const parsed = JSON.parse(r.tags_json || '[]')
    if (Array.isArray(parsed)) tags = parsed.map(String)
  } catch {}
  return {
    id: r.id,
    kind: r.kind,
    accountId: r.account_id,
    accountName: r.account_name,
    targetAccountId: r.target_account_id,
    targetAccountName: r.target_account_name,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categoryColor: r.category_color,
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
    createdAt: r.created_at
  }
}

export function listTransactions(
  userId: string,
  filters: {
    month?: string
    kind?: string
    accountId?: string
    categoryId?: string
    status?: string
    q?: string
  } = {}
): FinanceTransaction[] {
  ensureFinanceDefaults(userId)
  const where = ['t.user_id = ?']
  const params: unknown[] = [userId]

  if (filters.month) {
    where.push('t.occurred_on LIKE ?')
    params.push(`${normalizeMonth(filters.month)}-%`)
  }
  if (filters.kind && ['income', 'expense', 'transfer'].includes(filters.kind)) {
    where.push('t.kind = ?')
    params.push(filters.kind)
  }
  if (filters.accountId) {
    where.push('(t.account_id = ? OR t.target_account_id = ?)')
    params.push(filters.accountId, filters.accountId)
  }
  if (filters.categoryId) {
    where.push('t.category_id = ?')
    params.push(filters.categoryId)
  }
  if (filters.status && ['paid', 'pending'].includes(filters.status)) {
    where.push('t.status = ?')
    params.push(filters.status)
  }
  if (filters.q?.trim()) {
    const like = `%${filters.q.trim().toLowerCase()}%`
    where.push('(LOWER(t.description) LIKE ? OR LOWER(t.notes) LIKE ?)')
    params.push(like, like)
  }

  const rows = db
    .prepare(
      `SELECT
         t.*,
         a.name AS account_name,
         ta.name AS target_account_name,
         c.name AS category_name,
         c.color AS category_color
       FROM finance_transactions t
       JOIN finance_accounts a ON a.id = t.account_id
       LEFT JOIN finance_accounts ta ON ta.id = t.target_account_id
       LEFT JOIN finance_categories c ON c.id = t.category_id
       WHERE ${where.join(' AND ')}
       ORDER BY t.occurred_on DESC, t.created_at DESC
       LIMIT 500`
    )
    .all(...params) as TxJoinRow[]

  return rows.map(mapTx)
}

export function createTransaction(userId: string, rawBody: unknown): { transactions: FinanceTransaction[] } {
  ensureFinanceDefaults(userId)
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const kind: FinanceTxKind =
    body.kind === 'income' || body.kind === 'transfer' ? body.kind : 'expense'
  const accountId = String(body.accountId ?? '').trim()
  const account = db
    .prepare('SELECT id FROM finance_accounts WHERE id = ? AND user_id = ?')
    .get(accountId, userId)
  if (!account) throw new AppError('Selecione uma conta válida.', 400)

  let targetAccountId: string | null = null
  if (kind === 'transfer') {
    const rawTarget = String(body.targetAccountId ?? '').trim()
    if (!rawTarget || rawTarget === accountId) {
      throw new AppError('Selecione uma conta de destino diferente da conta de origem.', 400)
    }
    const target = db
      .prepare('SELECT id FROM finance_accounts WHERE id = ? AND user_id = ?')
      .get(rawTarget, userId)
    if (!target) throw new AppError('Conta de destino inválida.', 400)
    targetAccountId = rawTarget
  }

  let categoryId: string | null = null
  if (kind !== 'transfer' && body.categoryId) {
    const cat = db
      .prepare('SELECT id FROM finance_categories WHERE id = ? AND user_id = ?')
      .get(String(body.categoryId), userId)
    if (cat) categoryId = String(body.categoryId)
  }

  const description = String(body.description ?? '').trim()
  if (!description) throw new AppError('Informe uma descrição para o lançamento.', 400)
  const notes = String(body.notes ?? '').trim().slice(0, 500)
  const amountCents = parseCents(body.amountCents)
  const occurredOn = parseDate(body.occurredOn)
  const status: FinanceTxStatus = body.status === 'pending' ? 'pending' : 'paid'
  const tags = Array.isArray(body.tags)
    ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
    : []

  const installments = Math.min(48, Math.max(1, Math.round(Number(body.installments ?? 1) || 1)))
  const recurrenceMonths =
    installments === 1 ? Math.min(24, Math.max(1, Math.round(Number(body.recurrenceMonths ?? 1) || 1))) : 1
  const splitAmount = body.splitInstallmentAmount !== false
  if (splitAmount && amountCents < installments) {
    throw new AppError('O valor deve permitir pelo menos um centavo por parcela.', 400)
  }

  const now = new Date().toISOString()
  const createdIds: string[] = []
  const insert = db.prepare(
    `INSERT INTO finance_transactions
      (id, user_id, kind, account_id, target_account_id, category_id, description, notes, amount_cents, occurred_on, status, installment_group_id, installment_number, installment_total, recurrence_group_id, recurrence_freq, tags_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )

  db.transaction(() => {
    if (installments > 1) {
      const groupId = randomUUID()
      const basePerInstallment = splitAmount ? Math.floor(amountCents / installments) : amountCents
      const remainder = splitAmount ? amountCents - basePerInstallment * installments : 0
      for (let i = 0; i < installments; i++) {
        const id = randomUUID()
        const amt = basePerInstallment + (i === 0 ? remainder : 0)
        insert.run(
          id,
          userId,
          kind,
          accountId,
          targetAccountId,
          categoryId,
          `${description.slice(0, 100)} (${i + 1}/${installments})`,
          notes,
          amt,
          addMonthsToDate(occurredOn, i),
          i === 0 ? status : 'pending',
          groupId,
          i + 1,
          installments,
          null,
          null,
          JSON.stringify(tags),
          now,
          now
        )
        createdIds.push(id)
      }
    } else if (recurrenceMonths > 1) {
      const groupId = randomUUID()
      for (let i = 0; i < recurrenceMonths; i++) {
        const id = randomUUID()
        insert.run(
          id,
          userId,
          kind,
          accountId,
          targetAccountId,
          categoryId,
          description.slice(0, 120),
          notes,
          amountCents,
          addMonthsToDate(occurredOn, i),
          i === 0 ? status : 'pending',
          null,
          null,
          null,
          groupId,
          'monthly',
          JSON.stringify(tags),
          now,
          now
        )
        createdIds.push(id)
      }
    } else {
      const id = randomUUID()
      insert.run(
        id,
        userId,
        kind,
        accountId,
        targetAccountId,
        categoryId,
        description.slice(0, 120),
        notes,
        amountCents,
        occurredOn,
        status,
        null,
        null,
        null,
        null,
        null,
        JSON.stringify(tags),
        now,
        now
      )
      createdIds.push(id)
    }
  })()

  const placeholders = createdIds.map(() => '?').join(',')
  const rows = db
    .prepare(
      `SELECT t.*, a.name AS account_name, ta.name AS target_account_name, c.name AS category_name, c.color AS category_color
       FROM finance_transactions t
       JOIN finance_accounts a ON a.id = t.account_id
       LEFT JOIN finance_accounts ta ON ta.id = t.target_account_id
       LEFT JOIN finance_categories c ON c.id = t.category_id
       WHERE t.id IN (${placeholders})
       ORDER BY t.occurred_on ASC`
    )
    .all(...createdIds) as TxJoinRow[]

  return { transactions: rows.map(mapTx) }
}

export function updateTransaction(
  userId: string,
  txId: string,
  rawBody: unknown
): FinanceTransaction {
  const existing = db
    .prepare('SELECT * FROM finance_transactions WHERE id = ? AND user_id = ?')
    .get(txId, userId) as
    | {
        id: string
        kind: FinanceTxKind
        account_id: string
        target_account_id: string | null
        category_id: string | null
        description: string
        notes: string
        amount_cents: number
        occurred_on: string
        status: FinanceTxStatus
      }
    | undefined
  if (!existing) throw new AppError('Lançamento não encontrado.', 404)

  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const description =
    typeof body.description === 'string' && body.description.trim()
      ? body.description.trim().slice(0, 120)
      : existing.description
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : existing.notes
  const amountCents =
    body.amountCents !== undefined ? parseCents(body.amountCents) : existing.amount_cents
  const occurredOn = body.occurredOn !== undefined ? parseDate(body.occurredOn) : existing.occurred_on
  const status: FinanceTxStatus =
    body.status === 'paid' || body.status === 'pending' ? body.status : existing.status
  const accountId =
    typeof body.accountId === 'string' && body.accountId.trim()
      ? body.accountId.trim()
      : existing.account_id
  const categoryId =
    body.categoryId !== undefined
      ? body.categoryId
        ? String(body.categoryId)
        : null
      : existing.category_id

  if (!db.prepare('SELECT id FROM finance_accounts WHERE id = ? AND user_id = ?').get(accountId, userId)) {
    throw new AppError('Selecione uma conta válida.', 400)
  }
  if (existing.kind === 'transfer' && accountId === existing.target_account_id) {
    throw new AppError('Selecione uma conta de destino diferente da conta de origem.', 400)
  }
  if (categoryId && !db.prepare('SELECT id FROM finance_categories WHERE id = ? AND user_id = ?').get(categoryId, userId)) {
    throw new AppError('Categoria inválida.', 400)
  }

  db.prepare(
    `UPDATE finance_transactions
     SET description = ?, notes = ?, amount_cents = ?, occurred_on = ?, status = ?, account_id = ?, category_id = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    description,
    notes,
    amountCents,
    occurredOn,
    status,
    accountId,
    categoryId,
    new Date().toISOString(),
    txId,
    userId
  )

  const row = db
    .prepare(
      `SELECT t.*, a.name AS account_name, ta.name AS target_account_name, c.name AS category_name, c.color AS category_color
       FROM finance_transactions t
       JOIN finance_accounts a ON a.id = t.account_id
       LEFT JOIN finance_accounts ta ON ta.id = t.target_account_id
       LEFT JOIN finance_categories c ON c.id = t.category_id
       WHERE t.id = ? AND t.user_id = ?`
    )
    .get(txId, userId) as TxJoinRow
  return mapTx(row)
}

export function deleteTransaction(userId: string, txId: string, scope: 'single' | 'series' = 'single') {
  const existing = db
    .prepare(
      'SELECT id, installment_group_id, recurrence_group_id FROM finance_transactions WHERE id = ? AND user_id = ?'
    )
    .get(txId, userId) as
    | { id: string; installment_group_id: string | null; recurrence_group_id: string | null }
    | undefined
  if (!existing) throw new AppError('Lançamento não encontrado.', 404)

  if (scope === 'series' && existing.installment_group_id) {
    const res = db
      .prepare('DELETE FROM finance_transactions WHERE installment_group_id = ? AND user_id = ?')
      .run(existing.installment_group_id, userId)
    return { ok: true, deleted: res.changes }
  }
  if (scope === 'series' && existing.recurrence_group_id) {
    const res = db
      .prepare('DELETE FROM finance_transactions WHERE recurrence_group_id = ? AND user_id = ?')
      .run(existing.recurrence_group_id, userId)
    return { ok: true, deleted: res.changes }
  }

  db.prepare('DELETE FROM finance_transactions WHERE id = ? AND user_id = ?').run(txId, userId)
  return { ok: true, deleted: 1 }
}

export function listBudgets(userId: string, month?: string): FinanceBudget[] {
  ensureFinanceDefaults(userId)
  const targetMonth = normalizeMonth(month)
  const rows = db
    .prepare(
      `SELECT b.id, b.category_id, c.name AS category_name, c.color AS category_color, b.month, b.limit_cents,
              COALESCE((
                SELECT SUM(t.amount_cents)
                FROM finance_transactions t
                WHERE t.user_id = b.user_id AND t.category_id = b.category_id AND t.kind = 'expense' AND t.occurred_on LIKE b.month || '-%'
              ), 0) AS spent_cents
       FROM finance_budgets b
       JOIN finance_categories c ON c.id = b.category_id
       WHERE b.user_id = ? AND b.month = ?
       ORDER BY spent_cents DESC, c.name ASC`
    )
    .all(userId, targetMonth) as Array<{
    id: string
    category_id: string
    category_name: string
    category_color: string
    month: string
    limit_cents: number
    spent_cents: number
  }>

  return rows.map((r) => ({
    id: r.id,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categoryColor: r.category_color,
    month: r.month,
    limitCents: r.limit_cents,
    spentCents: r.spent_cents,
    percentUsed: r.limit_cents > 0 ? Math.round((r.spent_cents / r.limit_cents) * 100) : 0
  }))
}

export function upsertBudget(userId: string, rawBody: unknown): FinanceBudget {
  ensureFinanceDefaults(userId)
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const categoryId = String(body.categoryId ?? '').trim()
  const cat = db
    .prepare('SELECT id FROM finance_categories WHERE id = ? AND user_id = ?')
    .get(categoryId, userId)
  if (!cat) throw new AppError('Categoria inválida.', 400)

  const month = normalizeMonth(typeof body.month === 'string' ? body.month : undefined)
  const limitCents = parseCents(body.limitCents)
  const now = new Date().toISOString()

  db.prepare(
    `INSERT INTO finance_budgets (id, user_id, category_id, month, limit_cents, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, category_id, month) DO UPDATE SET
       limit_cents = excluded.limit_cents,
       updated_at = excluded.updated_at`
  ).run(randomUUID(), userId, categoryId, month, limitCents, now, now)

  return listBudgets(userId, month).find((b) => b.categoryId === categoryId)!
}

export function deleteBudget(userId: string, budgetId: string) {
  const res = db
    .prepare('DELETE FROM finance_budgets WHERE id = ? AND user_id = ?')
    .run(budgetId, userId)
  if (res.changes === 0) throw new AppError('Orçamento não encontrado.', 404)
  return { ok: true }
}

export function listGoals(userId: string): FinanceGoal[] {
  const rows = db
    .prepare('SELECT * FROM finance_goals WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as Array<{
    id: string
    name: string
    target_cents: number
    current_cents: number
    target_date: string | null
    color: string
    notes: string
    created_at: string
  }>

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    targetCents: r.target_cents,
    currentCents: r.current_cents,
    percentComplete:
      r.target_cents > 0 ? Math.min(100, Math.round((r.current_cents / r.target_cents) * 100)) : 0,
    targetDate: r.target_date,
    color: r.color,
    notes: r.notes,
    createdAt: r.created_at
  }))
}

export function createGoal(userId: string, rawBody: unknown): FinanceGoal {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const name = String(body.name ?? '').trim()
  if (!name) throw new AppError('Informe o nome da meta financeira.', 400)
  const targetCents = parseCents(body.targetCents)
  const currentCents = parseCents(body.currentCents ?? 0, true)
  const targetDate = body.targetDate ? parseDate(body.targetDate) : null
  const color =
    typeof body.color === 'string' && VALID_COLOR.test(body.color.trim())
      ? body.color.trim()
      : '#277966'
  const notes = String(body.notes ?? '').trim().slice(0, 300)
  const id = randomUUID()
  const now = new Date().toISOString()

  db.prepare(
    `INSERT INTO finance_goals (id, user_id, name, target_cents, current_cents, target_date, color, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, name.slice(0, 80), targetCents, currentCents, targetDate, color, notes, now, now)

  return listGoals(userId).find((g) => g.id === id)!
}

export function contributeGoal(userId: string, goalId: string, rawBody: unknown): FinanceGoal {
  const existing = db
    .prepare('SELECT id, current_cents FROM finance_goals WHERE id = ? AND user_id = ?')
    .get(goalId, userId) as { id: string; current_cents: number } | undefined
  if (!existing) throw new AppError('Meta não encontrada.', 404)

  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const delta = Math.round(Number(body.deltaCents ?? 0))
  if (!Number.isFinite(delta) || delta === 0) {
    throw new AppError('Informe um valor de aporte válido.', 400)
  }
  const next = Math.max(0, existing.current_cents + delta)
  db.prepare(
    'UPDATE finance_goals SET current_cents = ?, updated_at = ? WHERE id = ? AND user_id = ?'
  ).run(next, new Date().toISOString(), goalId, userId)

  return listGoals(userId).find((g) => g.id === goalId)!
}

export function deleteGoal(userId: string, goalId: string) {
  const res = db
    .prepare('DELETE FROM finance_goals WHERE id = ? AND user_id = ?')
    .run(goalId, userId)
  if (res.changes === 0) throw new AppError('Meta não encontrada.', 404)
  return { ok: true }
}

export function getOverview(userId: string, rawMonth?: string) {
  ensureFinanceDefaults(userId)
  const month = normalizeMonth(rawMonth)
  const accounts = listAccounts(userId, month)
  const categories = listCategories(userId)
  const budgets = listBudgets(userId, month)
  const goals = listGoals(userId)

  const monthTotals = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN kind = 'income' AND status = 'paid' THEN amount_cents ELSE 0 END), 0) AS paid_income,
         COALESCE(SUM(CASE WHEN kind = 'expense' AND status = 'paid' THEN amount_cents ELSE 0 END), 0) AS paid_expense,
         COALESCE(SUM(CASE WHEN kind = 'income' AND status = 'pending' THEN amount_cents ELSE 0 END), 0) AS pending_income,
         COALESCE(SUM(CASE WHEN kind = 'expense' AND status = 'pending' THEN amount_cents ELSE 0 END), 0) AS pending_expense,
         COALESCE(SUM(CASE WHEN kind = 'income' THEN amount_cents ELSE 0 END), 0) AS total_income,
         COALESCE(SUM(CASE WHEN kind = 'expense' THEN amount_cents ELSE 0 END), 0) AS total_expense
       FROM finance_transactions
       WHERE user_id = ? AND occurred_on LIKE ?`
    )
    .get(userId, `${month}-%`) as {
    paid_income: number
    paid_expense: number
    pending_income: number
    pending_expense: number
    total_income: number
    total_expense: number
  }

  const byCategory = db
    .prepare(
      `SELECT
         COALESCE(t.category_id, 'uncategorized') AS category_id,
         COALESCE(c.name, 'Sem categoria') AS name,
         COALESCE(c.color, '#94a3b8') AS color,
         SUM(t.amount_cents) AS spent_cents
       FROM finance_transactions t
       LEFT JOIN finance_categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND t.kind = 'expense' AND t.occurred_on LIKE ?
       GROUP BY COALESCE(t.category_id, 'uncategorized')
       ORDER BY spent_cents DESC`
    )
    .all(userId, `${month}-%`) as Array<{
    category_id: string
    name: string
    color: string
    spent_cents: number
  }>

  const budgetByCat = new Map(budgets.map((b) => [b.categoryId, b.limitCents]))

  const trendMonths = Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5))
  const trendStart = `${trendMonths[0]}-01`
  const trendEnd = `${month}-31`
  const trendRows = db
    .prepare(
      `SELECT substr(occurred_on, 1, 7) AS m,
         COALESCE(SUM(CASE WHEN kind = 'income' THEN amount_cents ELSE 0 END), 0) AS inc,
         COALESCE(SUM(CASE WHEN kind = 'expense' THEN amount_cents ELSE 0 END), 0) AS exp
       FROM finance_transactions
       WHERE user_id = ? AND occurred_on >= ? AND occurred_on <= ?
       GROUP BY substr(occurred_on, 1, 7)`
    )
    .all(userId, trendStart, trendEnd) as Array<{ m: string; inc: number; exp: number }>
  const trendMap = new Map(trendRows.map((r) => [r.m, r]))

  const monthlyTrend = trendMonths.map((m) => {
    const r = trendMap.get(m)
    const inc = r?.inc ?? 0
    const exp = r?.exp ?? 0
    return { month: m, incomeCents: inc, expenseCents: exp, balanceCents: inc - exp }
  })

  const netWorthCents = accounts
    .filter((a) => a.kind !== 'credit_card')
    .reduce((sum, a) => sum + a.currentBalanceCents, 0)
  const creditCardMonthCents = accounts
    .filter((a) => a.kind === 'credit_card')
    .reduce((sum, a) => sum + a.monthInvoiceCents, 0)

  const upcomingPending = db
    .prepare(
      `SELECT t.*, a.name AS account_name, ta.name AS target_account_name, c.name AS category_name, c.color AS category_color
       FROM finance_transactions t
       JOIN finance_accounts a ON a.id = t.account_id
       LEFT JOIN finance_accounts ta ON ta.id = t.target_account_id
       LEFT JOIN finance_categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND t.status = 'pending'
       ORDER BY t.occurred_on ASC
       LIMIT 8`
    )
    .all(userId) as TxJoinRow[]

  const balanceCents = monthTotals.total_income - monthTotals.total_expense
  const savingsRate =
    monthTotals.total_income > 0
      ? Math.round((balanceCents / monthTotals.total_income) * 100)
      : 0

  return {
    month,
    summary: {
      netWorthCents,
      creditCardMonthCents,
      incomeCents: monthTotals.total_income,
      expenseCents: monthTotals.total_expense,
      paidIncomeCents: monthTotals.paid_income,
      paidExpenseCents: monthTotals.paid_expense,
      pendingIncomeCents: monthTotals.pending_income,
      pendingExpenseCents: monthTotals.pending_expense,
      balanceCents,
      savingsRate
    },
    byCategory: byCategory.map((c) => ({
      categoryId: c.category_id,
      name: c.name,
      color: c.color,
      spentCents: c.spent_cents,
      budgetLimitCents: budgetByCat.get(c.category_id) ?? null
    })),
    monthlyTrend,
    accounts,
    categories,
    budgets,
    goals,
    upcomingPending: upcomingPending.map(mapTx)
  }
}
