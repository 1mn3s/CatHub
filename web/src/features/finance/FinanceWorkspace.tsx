import { ResponsiveActions } from '../../components/ActionMenu'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Landmark,
  Moon,
  PiggyBank,
  Plus,
  Receipt,
  Repeat,
  Search,
  Settings2,
  Sun,
  Tag,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X
} from 'lucide-react'
import { api } from '../../api'
import { HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { Dialog } from '../../components/Dialog'
import { Logo } from '../../components/Logo'

type AccountKind = 'checking' | 'savings' | 'cash' | 'investment' | 'credit_card'
type TxKind = 'income' | 'expense' | 'transfer'
type TxStatus = 'paid' | 'pending'

type FinanceAccount = {
  id: string
  name: string
  kind: AccountKind
  institution: string
  color: string
  initialBalanceCents: number
  currentBalanceCents: number
  creditLimitCents: number
  monthInvoiceCents: number
  closingDay: number | null
  dueDay: number | null
}

type FinanceCategory = {
  id: string
  name: string
  kind: 'income' | 'expense'
  color: string
  icon: string
  isDefault: boolean
}

type FinanceTransaction = {
  id: string
  kind: TxKind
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
  status: TxStatus
  installmentGroupId: string | null
  installmentNumber: number | null
  installmentTotal: number | null
  recurrenceGroupId: string | null
  recurrenceFreq: string | null
}

type FinanceBudget = {
  id: string
  categoryId: string
  categoryName: string
  categoryColor: string
  month: string
  limitCents: number
  spentCents: number
  percentUsed: number
}

type FinanceGoal = {
  id: string
  name: string
  targetCents: number
  currentCents: number
  percentComplete: number
  targetDate: string | null
  color: string
  notes: string
}

type FinanceOverview = {
  month: string
  summary: {
    netWorthCents: number
    creditCardMonthCents: number
    incomeCents: number
    expenseCents: number
    paidIncomeCents: number
    paidExpenseCents: number
    pendingIncomeCents: number
    pendingExpenseCents: number
    balanceCents: number
    savingsRate: number
  }
  byCategory: Array<{
    categoryId: string
    name: string
    color: string
    spentCents: number
    budgetLimitCents: number | null
  }>
  monthlyTrend: Array<{
    month: string
    incomeCents: number
    expenseCents: number
    balanceCents: number
  }>
  accounts: FinanceAccount[]
  categories: FinanceCategory[]
  budgets: FinanceBudget[]
  goals: FinanceGoal[]
  upcomingPending: FinanceTransaction[]
}

type Props = {
  theme: 'light' | 'dark'
  onTheme: () => void
  onSettings: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onChat: () => void
  onFlashcards: () => void
  onGraph: () => void
  onPlugins: () => void
  onCalendar: () => void
}

const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  checking: 'Conta Corrente',
  savings: 'Poupança',
  cash: 'Carteira / Dinheiro',
  investment: 'Investimentos',
  credit_card: 'Cartão de Crédito'
}

const SWATCHES = ['#277966', '#3b82f6', '#8b5cf6', '#f59e0b', '#ef4444', '#ec4899', '#06b6d4']

const brlFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

function formatMoney(cents: number): string {
  return brlFormatter.format((cents || 0) / 100)
}

function parseMoneyInputToCents(raw: string): number {
  const clean = raw.replace(/\s+/g, '').replace(/[R$]/g, '')
  const normalized =
    clean.includes(',') && clean.includes('.')
      ? clean.replace(/\./g, '').replace(',', '.')
      : clean.replace(',', '.')
  const num = Number(normalized)
  return Number.isFinite(num) ? Math.round(num * 100) : 0
}

function currentMonthStr(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function todayStr(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const idx = m - 1 + delta
  const yr = y + Math.floor(idx / 12)
  const mo = ((idx % 12) + 12) % 12
  return `${yr}-${String(mo + 1).padStart(2, '0')}`
}

function formatMonthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const raw = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(
    new Date(y, m - 1, 1)
  )
  return raw ? raw[0].toUpperCase() + raw.slice(1) : raw
}

function shortMonthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { month: 'short' })
    .format(new Date(y, m - 1, 1))
    .replace('.', '')
}

function formatDateBr(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

export function FinanceWorkspace({
  theme,
  onTheme,
  onSettings,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onFlashcards,
  onGraph,
  onPlugins,
  onCalendar
}: Props) {
  const [tab, setTab] = useState<'overview' | 'transactions' | 'accounts' | 'planning' | 'categories'>('overview')
  const [month, setMonth] = useState(currentMonthStr)
  const [overview, setOverview] = useState<FinanceOverview | null>(null)
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Ledger filters
  const [txKindFilter, setTxKindFilter] = useState('')
  const [txAccountFilter, setTxAccountFilter] = useState('')
  const [txCategoryFilter, setTxCategoryFilter] = useState('')
  const [txStatusFilter, setTxStatusFilter] = useState('')
  const [txQuery, setTxQuery] = useState('')

  // New transaction modal
  const [txModalOpen, setTxModalOpen] = useState(false)
  const [txKind, setTxKind] = useState<TxKind>('expense')
  const [txDesc, setTxDesc] = useState('')
  const [txAmount, setTxAmount] = useState('')
  const [txDate, setTxDate] = useState(todayStr)
  const [txAccountId, setTxAccountId] = useState('')
  const [txTargetAccountId, setTxTargetAccountId] = useState('')
  const [txCategoryId, setTxCategoryId] = useState('')
  const [txStatus, setTxStatus] = useState<TxStatus>('paid')
  const [txMode, setTxMode] = useState<'single' | 'installments' | 'recurring'>('single')
  const [txRepeatCount, setTxRepeatCount] = useState('2')
  const [txNotes, setTxNotes] = useState('')
  const [savingTx, setSavingTx] = useState(false)

  // New account modal
  const [accModalOpen, setAccModalOpen] = useState(false)
  const [accName, setAccName] = useState('')
  const [accKind, setAccKind] = useState<AccountKind>('checking')
  const [accInst, setAccInst] = useState('')
  const [accColor, setAccColor] = useState(SWATCHES[0])
  const [accInitial, setAccInitial] = useState('0')
  const [accLimit, setAccLimit] = useState('')
  const [accClosing, setAccClosing] = useState('25')
  const [accDue, setAccDue] = useState('5')
  const [savingAcc, setSavingAcc] = useState(false)

  // Budgets & goals forms
  const [budgetCatId, setBudgetCatId] = useState('')
  const [budgetLimit, setBudgetLimit] = useState('')
  const [goalName, setGoalName] = useState('')
  const [goalTarget, setGoalTarget] = useState('')
  const [goalCurrent, setGoalCurrent] = useState('')
  const [goalDate, setGoalDate] = useState('')
  const [contributeAmount, setContributeAmount] = useState<Record<string, string>>({})

  // New category form
  const [catName, setCatName] = useState('')
  const [catKind, setCatKind] = useState<'expense' | 'income'>('expense')
  const [catColor, setCatColor] = useState(SWATCHES[1])

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams({ month })
      if (txKindFilter) qs.set('kind', txKindFilter)
      if (txAccountFilter) qs.set('accountId', txAccountFilter)
      if (txCategoryFilter) qs.set('categoryId', txCategoryFilter)
      if (txStatusFilter) qs.set('status', txStatusFilter)
      if (txQuery.trim()) qs.set('q', txQuery.trim())

      const [ov, txRes] = await Promise.all([
        api<FinanceOverview>(`/finance/overview?month=${encodeURIComponent(month)}`),
        api<{ transactions: FinanceTransaction[] }>(`/finance/transactions?${qs.toString()}`)
      ])
      setOverview(ov)
      setTransactions(txRes.transactions || [])
      if (!txAccountId && ov.accounts.length > 0) setTxAccountId(ov.accounts[0].id)
      const firstExpenseCat = ov.categories.find((c) => c.kind === 'expense')
      if (!budgetCatId && firstExpenseCat) setBudgetCatId(firstExpenseCat.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar dados financeiros.')
    } finally {
      setLoading(false)
    }
  }, [month, txKindFilter, txAccountFilter, txCategoryFilter, txStatusFilter, txQuery, txAccountId, budgetCatId])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const categoriesForTxKind = useMemo(() => {
    if (!overview || txKind === 'transfer') return []
    return overview.categories.filter((c) => c.kind === txKind)
  }, [overview, txKind])

  const handleCreateTx = async (e: React.FormEvent) => {
    e.preventDefault()
    const amountCents = parseMoneyInputToCents(txAmount)
    if (amountCents <= 0) {
      setError('Informe um valor válido maior que zero.')
      return
    }
    setSavingTx(true)
    setError('')
    try {
      await api('/finance/transactions', {
        method: 'POST',
        body: JSON.stringify({
          kind: txKind,
          accountId: txAccountId || overview?.accounts[0]?.id,
          targetAccountId: txKind === 'transfer' ? txTargetAccountId : null,
          categoryId: txKind === 'transfer' ? null : txCategoryId || null,
          description: txDesc.trim(),
          notes: txNotes.trim(),
          amountCents,
          occurredOn: txDate,
          status: txStatus,
          installments: txMode === 'installments' ? Math.max(2, Number(txRepeatCount) || 2) : 1,
          recurrenceMonths: txMode === 'recurring' ? Math.max(2, Number(txRepeatCount) || 2) : 1
        })
      })
      setTxDesc('')
      setTxAmount('')
      setTxNotes('')
      setTxMode('single')
      setTxModalOpen(false)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o lançamento.')
    } finally {
      setSavingTx(false)
    }
  }

  const handleToggleTxStatus = async (tx: FinanceTransaction) => {
    try {
      await api(`/finance/transactions/${tx.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: tx.status === 'paid' ? 'pending' : 'paid' })
      })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar status.')
    }
  }

  const handleDeleteTx = async (tx: FinanceTransaction, scope: 'single' | 'series' = 'single') => {
    try {
      await api(`/finance/transactions/${tx.id}?scope=${scope}`, { method: 'DELETE' })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir lançamento.')
    }
  }

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingAcc(true)
    setError('')
    try {
      await api('/finance/accounts', {
        method: 'POST',
        body: JSON.stringify({
          name: accName.trim(),
          kind: accKind,
          institution: accInst.trim(),
          color: accColor,
          initialBalanceCents: accKind === 'credit_card' ? 0 : parseMoneyInputToCents(accInitial),
          creditLimitCents: accKind === 'credit_card' ? parseMoneyInputToCents(accLimit) : 0,
          closingDay: accKind === 'credit_card' ? Number(accClosing) || null : null,
          dueDay: accKind === 'credit_card' ? Number(accDue) || null : null
        })
      })
      setAccName('')
      setAccInst('')
      setAccInitial('0')
      setAccLimit('')
      setAccModalOpen(false)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar conta.')
    } finally {
      setSavingAcc(false)
    }
  }

  const handleDeleteAccount = async (accountId: string) => {
    try {
      await api(`/finance/accounts/${accountId}`, { method: 'DELETE' })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir conta.')
    }
  }

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault()
    const limitCents = parseMoneyInputToCents(budgetLimit)
    if (!budgetCatId || limitCents <= 0) return
    try {
      await api('/finance/budgets', {
        method: 'PUT',
        body: JSON.stringify({ categoryId: budgetCatId, month, limitCents })
      })
      setBudgetLimit('')
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar orçamento.')
    }
  }

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault()
    const targetCents = parseMoneyInputToCents(goalTarget)
    const currentCents = parseMoneyInputToCents(goalCurrent || '0')
    if (!goalName.trim() || targetCents <= 0) return
    try {
      await api('/finance/goals', {
        method: 'POST',
        body: JSON.stringify({
          name: goalName.trim(),
          targetCents,
          currentCents,
          targetDate: goalDate || null
        })
      })
      setGoalName('')
      setGoalTarget('')
      setGoalCurrent('')
      setGoalDate('')
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar meta.')
    }
  }

  const handleContributeGoal = async (goalId: string) => {
    const deltaCents = parseMoneyInputToCents(contributeAmount[goalId] || '')
    if (deltaCents <= 0) return
    try {
      await api(`/finance/goals/${goalId}/contribute`, {
        method: 'POST',
        body: JSON.stringify({ deltaCents })
      })
      setContributeAmount((prev) => ({ ...prev, [goalId]: '' }))
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar aporte.')
    }
  }

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!catName.trim()) return
    try {
      await api('/finance/categories', {
        method: 'POST',
        body: JSON.stringify({ name: catName.trim(), kind: catKind, color: catColor })
      })
      setCatName('')
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar categoria.')
    }
  }

  const maxTrendCents = useMemo(() => {
    if (!overview) return 1
    return Math.max(
      1,
      ...overview.monthlyTrend.flatMap((m) => [m.incomeCents, m.expenseCents])
    )
  }, [overview])

  return (
    <div className="hub-shell">
      <header className="hub-topbar">
        <div className="hub-topbar-left">
          <Logo compact />
          <HeaderNav
            active="finance"
            onLibrary={onLibrary}
            onCurriculum={onCurriculum}
            onDashboard={onDashboard}
            onChat={onChat}
            onFlashcards={onFlashcards}
            onGraph={onGraph}
            onPlugins={onPlugins}
            onCalendar={onCalendar}
            onFinance={() => {}}
          />
        </div>
        <ResponsiveActions className="hub-topbar-right">
          <div className="hub-actions">
            <button
              type="button"
              className="hub-btn sm"
              aria-label="Mês anterior"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
            >
              <ChevronLeft size={15} />
            </button>
            <strong style={{ fontSize: '0.88rem', minWidth: 122, textAlign: 'center' }}>
              {formatMonthLabel(month)}
            </strong>
            <button
              type="button"
              className="hub-btn sm"
              aria-label="Próximo mês"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
            >
              <ChevronRight size={15} />
            </button>
          </div>
          <button
            type="button"
            className="hub-btn primary sm"
            onClick={() => {
              setTxDate(`${month}-${String(Math.min(28, new Date().getDate())).padStart(2, '0')}`)
              setTxModalOpen(true)
            }}
          >
            <Plus size={15} /> Novo lançamento
          </button>
          <SidebarTools />
          <button
            type="button"
            className="icon-btn header-icon-btn"
            aria-label="Alternar tema"
            onClick={onTheme}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <button
            type="button"
            className="icon-btn header-icon-btn"
            aria-label="Configurações"
            onClick={onSettings}
          >
            <Settings2 size={19} />
          </button>
        </ResponsiveActions>
      </header>

      <main className="hub-body" id="main-content">
        <div className="hub-container">
          <section className="hub-hero">
            <div>
              <span className="hub-eyebrow">
                <Wallet size={14} /> Plugin · Finanças Pessoais
              </span>
              <h1>Gestão Financeira</h1>
              <p>
                Contas, cartões de crédito, lançamentos parcelados e recorrentes, orçamentos mensais
                e metas financeiras salvos localmente.
              </p>
            </div>
            <div className="hub-tabs" role="tablist" aria-label="Seções do financeiro">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'overview'}
                className={`hub-tab ${tab === 'overview' ? 'active' : ''}`}
                onClick={() => setTab('overview')}
              >
                <TrendingUp size={15} /> Visão Geral
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'transactions'}
                className={`hub-tab ${tab === 'transactions' ? 'active' : ''}`}
                onClick={() => setTab('transactions')}
              >
                <Receipt size={15} /> Lançamentos
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'accounts'}
                className={`hub-tab ${tab === 'accounts' ? 'active' : ''}`}
                onClick={() => setTab('accounts')}
              >
                <CreditCard size={15} /> Contas &amp; Cartões
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'planning'}
                className={`hub-tab ${tab === 'planning' ? 'active' : ''}`}
                onClick={() => setTab('planning')}
              >
                <Target size={15} /> Orçamentos &amp; Metas
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'categories'}
                className={`hub-tab ${tab === 'categories' ? 'active' : ''}`}
                onClick={() => setTab('categories')}
              >
                <Tag size={15} /> Categorias
              </button>
            </div>
          </section>

          {error && (
            <div className="hub-alert" role="alert">
              {error}
            </div>
          )}

          {loading && !overview ? (
            <div className="hub-empty">Carregando painel financeiro…</div>
          ) : overview && tab === 'overview' ? (
            <>
              <section className="hub-kpi-grid">
                <div className="hub-kpi">
                  <div className="hub-kpi-label">
                    <span>Saldo em contas</span>
                    <Landmark size={16} />
                  </div>
                  <div className="hub-kpi-value">{formatMoney(overview.summary.netWorthCents)}</div>
                  <div className="hub-kpi-sub">
                    {overview.accounts.filter((a) => a.kind !== 'credit_card').length} conta(s) ativa(s)
                    {overview.summary.creditCardMonthCents > 0
                      ? ` · Faturas do mês: ${formatMoney(overview.summary.creditCardMonthCents)}`
                      : ''}
                  </div>
                </div>

                <div className="hub-kpi">
                  <div className="hub-kpi-label">
                    <span>Receitas do mês</span>
                    <TrendingUp size={16} className="val-income" />
                  </div>
                  <div className="hub-kpi-value val-income">
                    {formatMoney(overview.summary.incomeCents)}
                  </div>
                  <div className="hub-kpi-sub">
                    Recebido: {formatMoney(overview.summary.paidIncomeCents)}
                    {overview.summary.pendingIncomeCents > 0
                      ? ` · A receber: ${formatMoney(overview.summary.pendingIncomeCents)}`
                      : ''}
                  </div>
                </div>

                <div className="hub-kpi">
                  <div className="hub-kpi-label">
                    <span>Despesas do mês</span>
                    <TrendingDown size={16} className="val-expense" />
                  </div>
                  <div className="hub-kpi-value val-expense">
                    {formatMoney(overview.summary.expenseCents)}
                  </div>
                  <div className="hub-kpi-sub">
                    Pago: {formatMoney(overview.summary.paidExpenseCents)}
                    {overview.summary.pendingExpenseCents > 0
                      ? ` · Pendente: ${formatMoney(overview.summary.pendingExpenseCents)}`
                      : ''}
                  </div>
                </div>

                <div className="hub-kpi">
                  <div className="hub-kpi-label">
                    <span>Balanço mensal</span>
                    <PiggyBank size={16} />
                  </div>
                  <div
                    className={`hub-kpi-value ${overview.summary.balanceCents >= 0 ? 'val-income' : 'val-expense'}`}
                  >
                    {formatMoney(overview.summary.balanceCents)}
                  </div>
                  <div className="hub-kpi-sub">
                    Taxa de poupança: <strong>{overview.summary.savingsRate}%</strong>
                  </div>
                </div>
              </section>

              <div className="fin-split">
                <section className="hub-card">
                  <div className="hub-card-head">
                    <h2>Fluxo dos últimos 6 meses</h2>
                    <div className="hub-actions" style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <span className="cal-dot" style={{ background: '#10b981' }} /> Receitas
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <span className="cal-dot" style={{ background: 'var(--danger)' }} /> Despesas
                      </span>
                    </div>
                  </div>
                  <div className="fin-chart-bars">
                    {overview.monthlyTrend.map((m) => (
                      <div key={m.month} className="fin-bar-col">
                        <div className="fin-bar-pair">
                          <div
                            className="fin-bar income"
                            style={{ height: `${Math.round((m.incomeCents / maxTrendCents) * 100)}%` }}
                            title={`Receitas ${m.month}: ${formatMoney(m.incomeCents)}`}
                          />
                          <div
                            className="fin-bar expense"
                            style={{ height: `${Math.round((m.expenseCents / maxTrendCents) * 100)}%` }}
                            title={`Despesas ${m.month}: ${formatMoney(m.expenseCents)}`}
                          />
                        </div>
                        <span className="fin-bar-label">{shortMonthLabel(m.month)}</span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="hub-card">
                  <div className="hub-card-head">
                    <h2>Gastos por categoria</h2>
                    <button type="button" className="hub-btn sm" onClick={() => setTab('planning')}>
                      Orçamentos
                    </button>
                  </div>
                  {overview.byCategory.length === 0 ? (
                    <div className="hub-empty" style={{ padding: '24px 8px' }}>
                      <span>Nenhuma despesa registrada neste mês.</span>
                    </div>
                  ) : (
                    <div className="fin-progress-list">
                      {overview.byCategory.slice(0, 7).map((cat) => {
                        const pct =
                          overview.summary.expenseCents > 0
                            ? Math.round((cat.spentCents / overview.summary.expenseCents) * 100)
                            : 0
                        return (
                          <div key={cat.categoryId} className="fin-progress-row">
                            <div className="fin-progress-meta">
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                <span className="cal-dot" style={{ background: cat.color }} />
                                <strong>{cat.name}</strong>
                              </span>
                              <span>
                                {formatMoney(cat.spentCents)} <small style={{ color: 'var(--muted)' }}>({pct}%)</small>
                              </span>
                            </div>
                            <div className="fin-track">
                              <div
                                className="fin-fill"
                                style={{ width: `${Math.min(100, pct)}%`, background: cat.color }}
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              </div>

              <div className="fin-split">
                <section className="hub-card">
                  <div className="hub-card-head">
                    <h2>
                      <Clock size={16} /> Pendências próximas
                    </h2>
                    <button
                      type="button"
                      className="hub-btn sm"
                      onClick={() => {
                        setTxStatusFilter('pending')
                        setTab('transactions')
                      }}
                    >
                      Ver todas
                    </button>
                  </div>
                  {overview.upcomingPending.length === 0 ? (
                    <div className="hub-empty" style={{ padding: '20px 8px' }}>
                      <CheckCircle2 size={24} />
                      <span>Tudo em dia! Nenhuma conta pendente.</span>
                    </div>
                  ) : (
                    <div className="fin-tx-list">
                      {overview.upcomingPending.map((tx) => (
                        <div key={tx.id} className="fin-tx-row" style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto' }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 650, fontSize: '0.88rem' }}>{tx.description}</div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                              {formatDateBr(tx.occurredOn)} · {tx.accountName}
                            </div>
                          </div>
                          <strong className={tx.kind === 'income' ? 'val-income' : 'val-expense'}>
                            {tx.kind === 'income' ? '+' : '−'} {formatMoney(tx.amountCents)}
                          </strong>
                          <button
                            type="button"
                            className="hub-btn sm"
                            onClick={() => void handleToggleTxStatus(tx)}
                          >
                            <CheckCircle2 size={14} /> Quitar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="hub-card">
                  <div className="hub-card-head">
                    <h2>
                      <Target size={16} /> Metas financeiras
                    </h2>
                    <button type="button" className="hub-btn sm" onClick={() => setTab('planning')}>
                      Gerenciar
                    </button>
                  </div>
                  {overview.goals.length === 0 ? (
                    <div className="hub-empty" style={{ padding: '20px 8px' }}>
                      <span>Crie metas como Reserva de Emergência ou Notebook Novo.</span>
                    </div>
                  ) : (
                    <div className="fin-progress-list">
                      {overview.goals.slice(0, 4).map((g) => (
                        <div key={g.id} className="fin-progress-row">
                          <div className="fin-progress-meta">
                            <strong>{g.name}</strong>
                            <span>
                              {formatMoney(g.currentCents)} / {formatMoney(g.targetCents)} ({g.percentComplete}%)
                            </span>
                          </div>
                          <div className="fin-track">
                            <div
                              className="fin-fill"
                              style={{ width: `${g.percentComplete}%`, background: g.color }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </>
          ) : overview && tab === 'transactions' ? (
            <section className="hub-card">
              <div className="hub-card-head" style={{ flexWrap: 'wrap' }}>
                <h2>Lançamentos de {formatMonthLabel(month)} ({transactions.length})</h2>
                <div className="fin-filters">
                  <div style={{ position: 'relative' }}>
                    <Search size={14} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--muted)' }} />
                    <input
                      className="fin-input"
                      style={{ paddingLeft: 30, width: 190 }}
                      placeholder="Buscar descrição…"
                      value={txQuery}
                      onChange={(e) => setTxQuery(e.target.value)}
                    />
                  </div>
                  <select className="fin-select" value={txKindFilter} onChange={(e) => setTxKindFilter(e.target.value)}>
                    <option value="">Todos os tipos</option>
                    <option value="expense">Despesas</option>
                    <option value="income">Receitas</option>
                    <option value="transfer">Transferências</option>
                  </select>
                  <select className="fin-select" value={txAccountFilter} onChange={(e) => setTxAccountFilter(e.target.value)}>
                    <option value="">Todas as contas</option>
                    {overview.accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                  <select className="fin-select" value={txCategoryFilter} onChange={(e) => setTxCategoryFilter(e.target.value)}>
                    <option value="">Todas as categorias</option>
                    {overview.categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  <select className="fin-select" value={txStatusFilter} onChange={(e) => setTxStatusFilter(e.target.value)}>
                    <option value="">Todos os status</option>
                    <option value="paid">Pagos</option>
                    <option value="pending">Pendentes</option>
                  </select>
                </div>
              </div>

              {transactions.length === 0 ? (
                <div className="hub-empty">
                  <Receipt size={32} />
                  <strong>Nenhum lançamento encontrado</strong>
                  <button
                    type="button"
                    className="hub-btn primary sm"
                    onClick={() => setTxModalOpen(true)}
                  >
                    <Plus size={14} /> Adicionar primeiro lançamento
                  </button>
                </div>
              ) : (
                <div className="fin-tx-list">
                  {transactions.map((tx) => (
                    <div key={tx.id} className="fin-tx-row">
                      <div>
                        {tx.kind === 'income' ? (
                          <ArrowUpCircle size={20} className="val-income" />
                        ) : tx.kind === 'transfer' ? (
                          <ArrowLeftRight size={20} style={{ color: 'var(--accent)' }} />
                        ) : (
                          <ArrowDownCircle size={20} className="val-expense" />
                        )}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{tx.description}</span>
                          {tx.recurrenceGroupId && (
                            <span className="hub-badge">
                              <Repeat size={11} /> Recorrente
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                          {formatDateBr(tx.occurredOn)} · {tx.accountName}
                          {tx.targetAccountName ? ` → ${tx.targetAccountName}` : ''}
                        </div>
                      </div>
                      <div className="fin-tx-hide-sm">
                        {tx.categoryName ? (
                          <span className="hub-badge">
                            <span className="cal-dot" style={{ background: tx.categoryColor || '#64748b' }} />
                            {tx.categoryName}
                          </span>
                        ) : (
                          <span className="hub-badge">Transferência</span>
                        )}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div
                          style={{ fontWeight: 700, fontSize: '0.95rem' }}
                          className={
                            tx.kind === 'income'
                              ? 'val-income'
                              : tx.kind === 'expense'
                                ? 'val-expense'
                                : ''
                          }
                        >
                          {tx.kind === 'income' ? '+' : tx.kind === 'expense' ? '−' : ''}{' '}
                          {formatMoney(tx.amountCents)}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleToggleTxStatus(tx)}
                          className={`hub-badge ${tx.status === 'paid' ? 'ok' : 'warn'}`}
                          style={{ cursor: 'pointer', marginTop: 3 }}
                        >
                          {tx.status === 'paid' ? 'Pago' : 'Pendente'}
                        </button>
                      </div>
                      <div className="hub-actions">
                        {(tx.installmentGroupId || tx.recurrenceGroupId) && (
                          <button
                            type="button"
                            className="hub-btn sm danger-ghost"
                            title="Excluir toda a série"
                            onClick={() => void handleDeleteTx(tx, 'series')}
                          >
                            Série
                          </button>
                        )}
                        <button
                          type="button"
                          className="hub-btn sm danger-ghost"
                          aria-label={`Excluir ${tx.description}`}
                          onClick={() => void handleDeleteTx(tx, 'single')}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : overview && tab === 'accounts' ? (
            <section className="hub-card">
              <div className="hub-card-head">
                <h2>Contas bancárias, carteiras e cartões</h2>
                <button type="button" className="hub-btn primary sm" onClick={() => setAccModalOpen(true)}>
                  <Plus size={14} /> Nova conta / cartão
                </button>
              </div>
              <div className="fin-accounts-grid">
                {overview.accounts.map((acc) => {
                  const isCard = acc.kind === 'credit_card'
                  const usedPct =
                    isCard && acc.creditLimitCents > 0
                      ? Math.min(100, Math.round((acc.monthInvoiceCents / acc.creditLimitCents) * 100))
                      : 0
                  return (
                    <article
                      key={acc.id}
                      className="fin-account-card"
                      style={{ ['--acc-color' as string]: acc.color }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '1.02rem' }}>{acc.name}</div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                            {ACCOUNT_KIND_LABELS[acc.kind]}
                            {acc.institution ? ` · ${acc.institution}` : ''}
                          </div>
                        </div>
                        {overview.accounts.length > 1 && (
                          <button
                            type="button"
                            className="hub-btn sm danger-ghost"
                            aria-label={`Excluir ${acc.name}`}
                            onClick={() => void handleDeleteAccount(acc.id)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>

                      {isCard ? (
                        <>
                          <div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>Fatura do mês</div>
                            <div className="hub-kpi-value val-expense" style={{ fontSize: '1.3rem' }}>
                              {formatMoney(acc.monthInvoiceCents)}
                            </div>
                          </div>
                          {acc.creditLimitCents > 0 && (
                            <div className="fin-progress-row">
                              <div className="fin-progress-meta" style={{ fontSize: '0.78rem' }}>
                                <span>Limite: {formatMoney(acc.creditLimitCents)}</span>
                                <span>{usedPct}% usado</span>
                              </div>
                              <div className="fin-track">
                                <div
                                  className="fin-fill"
                                  style={{
                                    width: `${usedPct}%`,
                                    background: usedPct >= 85 ? 'var(--danger)' : acc.color
                                  }}
                                />
                              </div>
                            </div>
                          )}
                          <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                            Fecha dia {acc.closingDay ?? '—'} · Vence dia {acc.dueDay ?? '—'}
                          </div>
                        </>
                      ) : (
                        <div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>Saldo atual</div>
                          <div
                            className={`hub-kpi-value ${acc.currentBalanceCents >= 0 ? 'val-income' : 'val-expense'}`}
                            style={{ fontSize: '1.35rem' }}
                          >
                            {formatMoney(acc.currentBalanceCents)}
                          </div>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            </section>
          ) : overview && tab === 'planning' ? (
            <div className="fin-split">
              <section className="hub-card">
                <div className="hub-card-head">
                  <h2>Orçamentos de {formatMonthLabel(month)}</h2>
                </div>
                <form className="fin-filters" style={{ marginBottom: 16 }} onSubmit={(e) => void handleSaveBudget(e)}>
                  <select
                    className="fin-select"
                    style={{ flex: 1 }}
                    value={budgetCatId}
                    onChange={(e) => setBudgetCatId(e.target.value)}
                  >
                    {overview.categories
                      .filter((c) => c.kind === 'expense')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                  <input
                    className="fin-input"
                    style={{ width: 130 }}
                    placeholder="Limite (R$)"
                    value={budgetLimit}
                    onChange={(e) => setBudgetLimit(e.target.value)}
                  />
                  <button type="submit" className="hub-btn primary sm">
                    Definir teto
                  </button>
                </form>

                {overview.budgets.length === 0 ? (
                  <div className="hub-empty" style={{ padding: '20px 8px' }}>
                    <span>Defina tetos mensais por categoria para acompanhar seus limites.</span>
                  </div>
                ) : (
                  <div className="fin-progress-list">
                    {overview.budgets.map((b) => {
                      const barColor =
                        b.percentUsed >= 100
                          ? 'var(--danger)'
                          : b.percentUsed >= 80
                            ? '#f59e0b'
                            : '#10b981'
                      return (
                        <div key={b.id} className="fin-progress-row">
                          <div className="fin-progress-meta">
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                              <span className="cal-dot" style={{ background: b.categoryColor }} />
                              <strong>{b.categoryName}</strong>
                            </span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                              <span>
                                {formatMoney(b.spentCents)} / {formatMoney(b.limitCents)} ({b.percentUsed}%)
                              </span>
                              <button
                                type="button"
                                className="hub-btn sm danger-ghost"
                                onClick={async () => {
                                  await api(`/finance/budgets/${b.id}`, { method: 'DELETE' })
                                  await loadAll()
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </span>
                          </div>
                          <div className="fin-track">
                            <div
                              className="fin-fill"
                              style={{ width: `${Math.min(100, b.percentUsed)}%`, background: barColor }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              <section className="hub-card">
                <div className="hub-card-head">
                  <h2>Metas financeiras</h2>
                </div>
                <form className="hub-form" style={{ marginBottom: 18 }} onSubmit={(e) => void handleCreateGoal(e)}>
                  <div className="hub-form-grid">
                    <input
                      className="fin-input"
                      placeholder="Nome da meta (ex.: Reserva)"
                      value={goalName}
                      onChange={(e) => setGoalName(e.target.value)}
                    />
                    <input
                      className="fin-input"
                      placeholder="Valor alvo (R$)"
                      value={goalTarget}
                      onChange={(e) => setGoalTarget(e.target.value)}
                    />
                    <input
                      className="fin-input"
                      placeholder="Já guardado (R$, opcional)"
                      value={goalCurrent}
                      onChange={(e) => setGoalCurrent(e.target.value)}
                    />
                    <input
                      className="fin-input"
                      type="date"
                      value={goalDate}
                      onChange={(e) => setGoalDate(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="hub-btn primary sm" style={{ alignSelf: 'flex-start' }}>
                    <Plus size={14} /> Criar meta
                  </button>
                </form>

                {overview.goals.length === 0 ? (
                  <div className="hub-empty" style={{ padding: '16px 8px' }}>
                    <span>Nenhuma meta criada ainda.</span>
                  </div>
                ) : (
                  <div className="fin-progress-list">
                    {overview.goals.map((g) => (
                      <div
                        key={g.id}
                        style={{
                          padding: 12,
                          borderRadius: 12,
                          border: '1px solid var(--border)',
                          background: 'var(--surface2)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8
                        }}
                      >
                        <div className="fin-progress-meta">
                          <strong>{g.name}</strong>
                          <span>
                            {formatMoney(g.currentCents)} / {formatMoney(g.targetCents)} ({g.percentComplete}%)
                          </span>
                        </div>
                        <div className="fin-track" style={{ background: 'var(--surface)' }}>
                          <div
                            className="fin-fill"
                            style={{ width: `${g.percentComplete}%`, background: g.color }}
                          />
                        </div>
                        <div className="hub-actions" style={{ justifyContent: 'space-between' }}>
                          <div className="hub-actions">
                            <input
                              className="fin-input"
                              style={{ width: 110, height: 32 }}
                              placeholder="+ R$"
                              value={contributeAmount[g.id] || ''}
                              onChange={(e) =>
                                setContributeAmount((prev) => ({ ...prev, [g.id]: e.target.value }))
                              }
                            />
                            <button
                              type="button"
                              className="hub-btn sm"
                              onClick={() => void handleContributeGoal(g.id)}
                            >
                              Aportar
                            </button>
                          </div>
                          <button
                            type="button"
                            className="hub-btn sm danger-ghost"
                            onClick={async () => {
                              await api(`/finance/goals/${g.id}`, { method: 'DELETE' })
                              await loadAll()
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          ) : overview && tab === 'categories' ? (
            <section className="hub-card">
              <div className="hub-card-head">
                <h2>Categorias de receitas e despesas</h2>
              </div>
              <form className="fin-filters" style={{ marginBottom: 18 }} onSubmit={(e) => void handleCreateCategory(e)}>
                <input
                  className="fin-input"
                  placeholder="Nova categoria…"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                />
                <select
                  className="fin-select"
                  value={catKind}
                  onChange={(e) => setCatKind(e.target.value as 'expense' | 'income')}
                >
                  <option value="expense">Despesa</option>
                  <option value="income">Receita</option>
                </select>
                <input
                  type="color"
                  value={catColor}
                  onChange={(e) => setCatColor(e.target.value)}
                  style={{ width: 42, height: 38, borderRadius: 8, border: '1px solid var(--border)', background: 'transparent' }}
                />
                <button type="submit" className="hub-btn primary sm">
                  <Plus size={14} /> Adicionar
                </button>
              </form>

              <div className="fin-split">
                {(['expense', 'income'] as const).map((kind) => (
                  <div key={kind}>
                    <h3 style={{ margin: '0 0 10px', fontSize: '0.92rem' }}>
                      {kind === 'expense' ? 'Despesas' : 'Receitas'}
                    </h3>
                    <div className="fin-tx-list">
                      {overview.categories
                        .filter((c) => c.kind === kind)
                        .map((c) => (
                          <div
                            key={c.id}
                            className="fin-tx-row"
                            style={{ gridTemplateColumns: 'minmax(0,1fr) auto', padding: '9px 12px' }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                              <span className="cal-dot" style={{ background: c.color }} />
                              {c.name}
                            </span>
                            <button
                              type="button"
                              className="hub-btn sm danger-ghost"
                              onClick={async () => {
                                await api(`/finance/categories/${c.id}`, { method: 'DELETE' })
                                await loadAll()
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </main>

      {txModalOpen && overview && (
        <Dialog labelledBy="new-tx-title" className="settings-modal" onClose={() => setTxModalOpen(false)}>
          <div className="modal-heading">
            <h2 id="new-tx-title">Novo lançamento financeiro</h2>
            <button type="button" className="icon-btn" aria-label="Fechar" onClick={() => setTxModalOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <form className="hub-form" onSubmit={(e) => void handleCreateTx(e)}>
            <div className="hub-tabs">
              {([
                ['expense', 'Despesa'],
                ['income', 'Receita'],
                ['transfer', 'Transferência']
              ] as const).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`hub-tab ${txKind === k ? 'active' : ''}`}
                  onClick={() => {
                    setTxKind(k)
                    setTxCategoryId('')
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="hub-form-grid">
              <label className="hub-field">
                Descrição
                <input
                  required
                  placeholder="Ex.: Supermercado, Mensalidade, Salário…"
                  value={txDesc}
                  onChange={(e) => setTxDesc(e.target.value)}
                />
              </label>
              <label className="hub-field">
                Valor (R$)
                <input
                  required
                  placeholder="150,00"
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                />
              </label>
              <label className="hub-field">
                Data
                <input type="date" required value={txDate} onChange={(e) => setTxDate(e.target.value)} />
              </label>
              <label className="hub-field">
                Status
                <select value={txStatus} onChange={(e) => setTxStatus(e.target.value as TxStatus)}>
                  <option value="paid">Pago / Efetivado</option>
                  <option value="pending">Pendente / Agendado</option>
                </select>
              </label>
              <label className="hub-field">
                {txKind === 'transfer' ? 'Conta de origem' : 'Conta / Cartão'}
                <select value={txAccountId} onChange={(e) => setTxAccountId(e.target.value)}>
                  {overview.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              {txKind === 'transfer' ? (
                <label className="hub-field">
                  Conta de destino
                  <select
                    required
                    value={txTargetAccountId}
                    onChange={(e) => setTxTargetAccountId(e.target.value)}
                  >
                    <option value="">Selecione…</option>
                    {overview.accounts
                      .filter((a) => a.id !== txAccountId)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                </label>
              ) : (
                <label className="hub-field">
                  Categoria
                  <select value={txCategoryId} onChange={(e) => setTxCategoryId(e.target.value)}>
                    <option value="">Sem categoria</option>
                    {categoriesForTxKind.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="hub-field">
                Repetição / Parcelamento
                <select
                  value={txMode}
                  onChange={(e) => setTxMode(e.target.value as 'single' | 'installments' | 'recurring')}
                >
                  <option value="single">Lançamento único</option>
                  <option value="installments">Parcelado (divide o valor)</option>
                  <option value="recurring">Recorrente mensal (repete o valor)</option>
                </select>
              </label>
              {txMode !== 'single' && (
                <label className="hub-field">
                  {txMode === 'installments' ? 'Número de parcelas (2–48)' : 'Quantidade de meses (2–24)'}
                  <input
                    type="number"
                    min={2}
                    max={txMode === 'installments' ? 48 : 24}
                    value={txRepeatCount}
                    onChange={(e) => setTxRepeatCount(e.target.value)}
                  />
                </label>
              )}
            </div>

            <label className="hub-field">
              Observações (opcional)
              <input
                placeholder="Detalhes adicionais…"
                value={txNotes}
                onChange={(e) => setTxNotes(e.target.value)}
              />
            </label>

            <div className="hub-actions" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="hub-btn" onClick={() => setTxModalOpen(false)}>
                Cancelar
              </button>
              <button type="submit" className="hub-btn primary" disabled={savingTx}>
                {savingTx ? 'Salvando…' : 'Salvar lançamento'}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {accModalOpen && (
        <Dialog labelledBy="new-acc-title" className="settings-modal" onClose={() => setAccModalOpen(false)}>
          <div className="modal-heading">
            <h2 id="new-acc-title">Nova conta ou cartão de crédito</h2>
            <button type="button" className="icon-btn" aria-label="Fechar" onClick={() => setAccModalOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <form className="hub-form" onSubmit={(e) => void handleCreateAccount(e)}>
            <div className="hub-form-grid">
              <label className="hub-field">
                Nome
                <input
                  required
                  placeholder="Ex.: Nubank, Inter, Carteira…"
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                />
              </label>
              <label className="hub-field">
                Tipo
                <select value={accKind} onChange={(e) => setAccKind(e.target.value as AccountKind)}>
                  <option value="checking">Conta Corrente</option>
                  <option value="credit_card">Cartão de Crédito</option>
                  <option value="savings">Poupança</option>
                  <option value="investment">Investimentos</option>
                  <option value="cash">Carteira / Dinheiro</option>
                </select>
              </label>
              <label className="hub-field">
                Instituição (opcional)
                <input
                  placeholder="Banco ou bandeira"
                  value={accInst}
                  onChange={(e) => setAccInst(e.target.value)}
                />
              </label>
              {accKind === 'credit_card' ? (
                <>
                  <label className="hub-field">
                    Limite do cartão (R$)
                    <input
                      placeholder="3000,00"
                      value={accLimit}
                      onChange={(e) => setAccLimit(e.target.value)}
                    />
                  </label>
                  <label className="hub-field">
                    Dia de fechamento
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={accClosing}
                      onChange={(e) => setAccClosing(e.target.value)}
                    />
                  </label>
                  <label className="hub-field">
                    Dia de vencimento
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={accDue}
                      onChange={(e) => setAccDue(e.target.value)}
                    />
                  </label>
                </>
              ) : (
                <label className="hub-field">
                  Saldo inicial (R$)
                  <input
                    placeholder="0,00"
                    value={accInitial}
                    onChange={(e) => setAccInitial(e.target.value)}
                  />
                </label>
              )}
            </div>
            <div className="hub-field">
              <span>Cor</span>
              <div className="hub-actions">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setAccColor(c)}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 999,
                      border: accColor === c ? '3px solid var(--text)' : '2px solid transparent',
                      background: c,
                      cursor: 'pointer'
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="hub-actions" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="hub-btn" onClick={() => setAccModalOpen(false)}>
                Cancelar
              </button>
              <button type="submit" className="hub-btn primary" disabled={savingAcc}>
                {savingAcc ? 'Criando…' : 'Criar conta'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
