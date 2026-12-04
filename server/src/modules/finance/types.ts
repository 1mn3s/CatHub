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

export type FinanceCategoryRow = {
  id: string
  name: string
  kind: 'income' | 'expense'
  color: string
  icon: string
  is_default: number
}
