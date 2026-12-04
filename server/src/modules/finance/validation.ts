import { AppError } from '../../http/errors.js'
import type { FinanceAccountKind } from './types.js'

export const VALID_ACCOUNT_KINDS = new Set<FinanceAccountKind>([
  'checking',
  'savings',
  'cash',
  'investment',
  'credit_card'
])
export const VALID_COLOR = /^#[0-9a-fA-F]{6}$/
export const VALID_DATE = /^\d{4}-\d{2}-\d{2}$/
export const VALID_MONTH = /^\d{4}-\d{2}$/

export const DEFAULT_CATEGORIES: Array<{
  name: string
  kind: 'income' | 'expense'
  color: string
  icon: string
}> = [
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

export function currentMonthIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function normalizeMonth(raw?: string): string {
  if (raw) {
    const month = raw.trim()
    if (!VALID_MONTH.test(month) || Number(month.slice(5)) < 1 || Number(month.slice(5)) > 12) {
      throw new AppError('Mês inválido (use AAAA-MM).', 400)
    }
    return month
  }
  return currentMonthIso()
}

export function parseDate(raw: unknown): string {
  const date = typeof raw === 'string' ? raw.trim() : ''
  const parsed = new Date(`${date}T00:00:00.000Z`)
  if (
    !VALID_DATE.test(date) ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    throw new AppError('Data inválida (use uma data existente no formato AAAA-MM-DD).', 400)
  }
  return date
}

export function addMonthsToDate(isoDate: string, monthsToAdd: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const targetMonthIndex = m - 1 + monthsToAdd
  const targetYear = y + Math.floor(targetMonthIndex / 12)
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  const clampedDay = Math.min(d, lastDay)
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const idx = m - 1 + delta
  const yr = y + Math.floor(idx / 12)
  const mo = ((idx % 12) + 12) % 12
  return `${yr}-${String(mo + 1).padStart(2, '0')}`
}

export function parseCents(raw: unknown, allowZero = false): number {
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
