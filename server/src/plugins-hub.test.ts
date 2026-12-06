import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseIcsCalendar } from './modules/calendar/ics.js'

const tempDir = mkdtempSync(join(tmpdir(), 'cathub-plugins-hub-'))
process.env.DATA_DIR = tempDir
process.env.CATSTUDY_MODE = 'AUTHENTICATED'
process.env.PUBLIC_ORIGIN = 'http://localhost:5173'

const { createApp } = await import('./app.js')
const calendarService = await import('./modules/calendar/service.js')
const { db } = await import('./persistence/connection.js')

const app = createApp()
let sessionCookie = ''

async function ensureAuthCookie() {
  if (sessionCookie) return sessionCookie
  const res = await app.request('/api/auth/setup', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:5173',
      'content-type': 'application/json'
    },
    body: JSON.stringify({ username: 'hubowner', password: 'strong-password-123' })
  })
  const raw = res.headers.get('set-cookie') || ''
  sessionCookie = raw.split(';')[0]
  return sessionCookie
}

async function apiJson<T = Record<string, unknown>>(
  path: string,
  init?: RequestInit
): Promise<{ status: number; body: T }> {
  const cookie = await ensureAuthCookie()
  const res = await app.request(path, {
    ...init,
    headers: {
      origin: 'http://localhost:5173',
      cookie,
      'content-type': 'application/json',
      ...(init?.headers ?? {})
    }
  })
  const body = (await res.json()) as T
  return { status: res.status, body }
}

test('iCal parser reads standard, all-day, VALARM-nested and RRULE recurring events', () => {
  const sampleIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
    'BEGIN:VEVENT',
    'UID:evt-1@google.com',
    'DTSTART:20261130T140000Z',
    'DTEND:20261130T153000Z',
    'SUMMARY:Aula de Arquitetura\\, Turma A',
    'DESCRIPTION:Revisar capítulos 1 e 2\\nTrazer caderno',
    'LOCATION:Sala 204',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:This is an event reminder',
    'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:evt-allday@google.com',
    'DTSTART;VALUE=DATE:20261201',
    'DTEND;VALUE=DATE:20261202',
    'SUMMARY:Entrega do Projeto',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:evt-rec@google.com',
    'DTSTART:20261130T180000Z',
    'DTEND:20261130T190000Z',
    'RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=MO',
    'SUMMARY:Reunião Semanal',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')

  const events = parseIcsCalendar(sampleIcs, {
    now: new Date('2026-11-30T12:00:00Z')
  })

  assert.equal(events.length, 5)
  const first = events.find((e) => e.uid === 'evt-1@google.com')
  assert.ok(first)
  assert.equal(first.title, 'Aula de Arquitetura, Turma A')
  assert.equal(first.description, 'Revisar capítulos 1 e 2\nTrazer caderno')
  assert.equal(first.location, 'Sala 204')
  assert.equal(first.allDay, false)

  const allDay = events.find((e) => e.uid === 'evt-allday@google.com')
  assert.ok(allDay)
  assert.equal(allDay.allDay, true)
  assert.equal(allDay.startAt.slice(0, 10), '2026-12-01')

  const recurring = events.filter((e) => e.title === 'Reunião Semanal')
  assert.equal(recurring.length, 3)

  assert.throws(() => parseIcsCalendar('<html>not a calendar</html>'), /iCal/)
})

test('Plugin Hub API lists builtin plugins and persists enable/disable state', async () => {
  const initial = await apiJson<{ plugins: Array<{ id: string; enabled: boolean }> }>('/api/plugins')
  assert.equal(initial.status, 200)
  assert.ok(initial.body.plugins.some((p) => p.id === 'studies' && p.enabled === false))
  assert.ok(initial.body.plugins.some((p) => p.id === 'calendar' && p.enabled === true))
  assert.ok(initial.body.plugins.some((p) => p.id === 'finance' && p.enabled === true))
  assert.ok(initial.body.plugins.some((p) => p.id === 'drive-vault' && p.enabled === true))

  const disabled = await apiJson<{ plugin: { id: string; enabled: boolean } }>(
    '/api/plugins/calendar',
    { method: 'PATCH', body: JSON.stringify({ enabled: false }) }
  )
  assert.equal(disabled.status, 200)
  assert.equal(disabled.body.plugin.enabled, false)

  const reloaded = await apiJson<{ plugins: Array<{ id: string; enabled: boolean }> }>('/api/plugins')
  assert.equal(reloaded.body.plugins.find((p) => p.id === 'calendar')?.enabled, false)

  await apiJson('/api/plugins/calendar', { method: 'PATCH', body: JSON.stringify({ enabled: true }) })
})

test('Calendar plugin receives read-only iCal feed and caches events in SQLite', async () => {
  const created = await apiJson<{ feed: { id: string; provider: string; url: string } }>(
    '/api/calendar/feeds',
    {
      method: 'POST',
      body: JSON.stringify({
        name: 'Google Estudos',
        url: 'webcal://calendar.google.com/calendar/ical/test/basic.ics',
        color: '#3b82f6',
        skipSync: true
      })
    }
  )
  assert.equal(created.status, 201)
  assert.equal(created.body.feed.provider, 'google')
  assert.ok(created.body.feed.url.startsWith('https://'))

  const owner = db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string }
  const mockIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:prova-1',
    'DTSTART:20261205T130000Z',
    'DTEND:20261205T150000Z',
    'SUMMARY:Prova de Cálculo',
    'LOCATION:Bloco B',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')

  const syncRes = await calendarService.syncFeed(owner.id, created.body.feed.id, async () => {
    return new Response(mockIcs, { status: 200, headers: { 'content-type': 'text/calendar' } })
  })
  assert.equal(syncRes.imported, 1)
  assert.equal(syncRes.feed.lastError, null)

  const listed = await apiJson<{ events: Array<{ title: string; feedName: string }> }>(
    '/api/calendar/events?from=2026-12-01T00:00:00Z&to=2026-12-31T23:59:59Z'
  )
  assert.equal(listed.status, 200)
  assert.equal(listed.body.events.length, 1)
  assert.equal(listed.body.events[0].title, 'Prova de Cálculo')
  assert.equal(listed.body.events[0].feedName, 'Google Estudos')
})

test('Finance plugin manages accounts, cards, installments, transfers, budgets, goals and overview', async () => {
  const initialOverview = await apiJson<{
    accounts: Array<{ id: string; name: string }>
    categories: Array<{ id: string; name: string; kind: string }>
  }>('/api/finance/overview?month=2026-11')
  assert.equal(initialOverview.status, 200)
  assert.ok(initialOverview.body.accounts.length >= 1)
  assert.ok(initialOverview.body.categories.length >= 10)

  const mainAccId = initialOverview.body.accounts[0].id
  const salaryCat = initialOverview.body.categories.find((c) => c.kind === 'income')!
  const foodCat = initialOverview.body.categories.find((c) => c.name === 'Alimentação')!

  const cardRes = await apiJson<{ account: { id: string; kind: string } }>('/api/finance/accounts', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Nubank Ultravioleta',
      kind: 'credit_card',
      institution: 'Nubank',
      creditLimitCents: 500_000,
      closingDay: 24,
      dueDay: 1
    })
  })
  assert.equal(cardRes.status, 201)
  const cardId = cardRes.body.account.id

  const savingsRes = await apiJson<{ account: { id: string } }>('/api/finance/accounts', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Reserva',
      kind: 'savings',
      initialBalanceCents: 100_000
    })
  })
  const savingsId = savingsRes.body.account.id

  // Income R$ 5.000,00
  await apiJson('/api/finance/transactions', {
    method: 'POST',
    body: JSON.stringify({
      kind: 'income',
      accountId: mainAccId,
      categoryId: salaryCat.id,
      description: 'Salário Novembro',
      amountCents: 500_000,
      occurredOn: '2026-11-05',
      status: 'paid'
    })
  })

  // Installment purchase on credit card: R$ 900,00 in 3x
  const instRes = await apiJson<{ transactions: Array<{ id: string; amountCents: number; occurredOn: string }> }>(
    '/api/finance/transactions',
    {
      method: 'POST',
      body: JSON.stringify({
        kind: 'expense',
        accountId: cardId,
        categoryId: foodCat.id,
        description: 'Compras do Mês',
        amountCents: 90_000,
        occurredOn: '2026-11-10',
        status: 'paid',
        installments: 3
      })
    }
  )
  assert.equal(instRes.status, 201)
  assert.equal(instRes.body.transactions.length, 3)
  assert.equal(instRes.body.transactions[0].amountCents, 30_000)
  assert.equal(instRes.body.transactions[1].occurredOn, '2026-12-10')

  // Transfer R$ 1.000,00 from main account to savings
  await apiJson('/api/finance/transactions', {
    method: 'POST',
    body: JSON.stringify({
      kind: 'transfer',
      accountId: mainAccId,
      targetAccountId: savingsId,
      description: 'Aporte Reserva',
      amountCents: 100_000,
      occurredOn: '2026-11-12',
      status: 'paid'
    })
  })

  // Budget R$ 600,00 for Alimentação in 2026-11 (spent 300 -> 50%)
  const budgetRes = await apiJson<{ budget: { percentUsed: number; spentCents: number } }>(
    '/api/finance/budgets',
    {
      method: 'PUT',
      body: JSON.stringify({ categoryId: foodCat.id, month: '2026-11', limitCents: 60_000 })
    }
  )
  assert.equal(budgetRes.body.budget.spentCents, 30_000)
  assert.equal(budgetRes.body.budget.percentUsed, 50)

  // Financial Goal + Contribution
  const goalRes = await apiJson<{ goal: { id: string; percentComplete: number } }>(
    '/api/finance/goals',
    {
      method: 'POST',
      body: JSON.stringify({ name: 'Notebook Novo', targetCents: 400_000, currentCents: 100_000 })
    }
  )
  assert.equal(goalRes.body.goal.percentComplete, 25)
  const contribRes = await apiJson<{ goal: { currentCents: number; percentComplete: number } }>(
    `/api/finance/goals/${goalRes.body.goal.id}/contribute`,
    { method: 'POST', body: JSON.stringify({ deltaCents: 100_000 }) }
  )
  assert.equal(contribRes.body.goal.currentCents, 200_000)
  assert.equal(contribRes.body.goal.percentComplete, 50)

  const ov = await apiJson<{
    summary: { netWorthCents: number; incomeCents: number; expenseCents: number; creditCardMonthCents: number }
  }>('/api/finance/overview?month=2026-11')
  assert.equal(ov.body.summary.incomeCents, 500_000)
  assert.equal(ov.body.summary.expenseCents, 30_000)
  assert.equal(ov.body.summary.creditCardMonthCents, 30_000)
  // Main (500k - 100k = 400k) + Savings (100k + 100k = 200k) = 600k
  assert.equal(ov.body.summary.netWorthCents, 600_000)
})

test('Zero-Knowledge Drive Vault encrypts notes with AES-256-GCM so Google never sees plaintext', async () => {
  const secretTitle = 'Nota Ultra Secreta Zero Knowledge 9981'
  const createdPage = await apiJson<{ page: { id: string } }>('/api/pages', {
    method: 'POST',
    body: JSON.stringify({ title: secretTitle })
  })
  assert.equal(createdPage.status, 201)

  const cookie = await ensureAuthCookie()
  const exportRes = await app.request('/api/drive-vault/export-local', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:5173',
      cookie,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ passphrase: 'minha-frase-secreta-forte' })
  })
  assert.equal(exportRes.status, 200)
  const rawVaultText = await exportRes.text()

  // Google/Drive only receives opaque AES-256-GCM ciphertext — never the note title!
  assert.equal(rawVaultText.includes(secretTitle), false)
  const parsed = JSON.parse(rawVaultText) as { format: string; cipher: string }
  assert.equal(parsed.format, 'cathub-encrypted-vault')
  assert.equal(parsed.cipher, 'aes-256-gcm')

  // Wrong passphrase must be rejected cleanly
  const badImport = await apiJson<{ error: string }>('/api/drive-vault/import-local', {
    method: 'POST',
    body: JSON.stringify({ vaultContent: rawVaultText, passphrase: 'senha-errada-123' })
  })
  assert.equal(badImport.status, 400)

  // Correct passphrase decrypts and restores successfully (including Finance + Calendar + Plugins)
  const okImport = await apiJson<{
    ok: boolean
    restored: {
      importedFinanceAccounts: number
      importedFinanceTransactions: number
      importedFinanceBudgets: number
      importedFinanceGoals: number
      importedCalendarFeeds: number
    }
  }>('/api/drive-vault/import-local', {
    method: 'POST',
    body: JSON.stringify({ vaultContent: rawVaultText, passphrase: 'minha-frase-secreta-forte' })
  })
  assert.equal(okImport.status, 200)
  assert.equal(okImport.body.ok, true)
  assert.ok(okImport.body.restored.importedFinanceAccounts >= 3)
  assert.ok(okImport.body.restored.importedFinanceTransactions >= 5)
  assert.ok(okImport.body.restored.importedFinanceBudgets >= 1)
  assert.ok(okImport.body.restored.importedFinanceGoals >= 1)
  // Duplicate calendar feed URL is skipped automatically on same-user restore
  assert.equal(okImport.body.restored.importedCalendarFeeds, 0)
})

test('JSON backup exports and restores Finance, Calendar feeds, and Plugin states cleanly', async () => {
  const backupRes = await apiJson<{
    version: number
    finance: {
      accounts: unknown[]
      categories: unknown[]
      transactions: unknown[]
      budgets: unknown[]
      goals: unknown[]
    }
    calendar: { feeds: Array<{ url: string; name: string }> }
    plugins: Array<{ pluginId: string; enabled: boolean }>
  }>('/api/backup')
  assert.equal(backupRes.status, 200)
  assert.equal(backupRes.body.version, 6)
  assert.ok(backupRes.body.finance.accounts.length >= 3)
  assert.ok(backupRes.body.finance.transactions.length >= 5)
  assert.ok(backupRes.body.finance.budgets.length >= 1)
  assert.ok(backupRes.body.finance.goals.length >= 1)
  assert.ok(backupRes.body.calendar.feeds.some((f) => f.name === 'Google Estudos'))
  assert.ok(Array.isArray(backupRes.body.plugins))

  // Remove calendar feed then restore from JSON backup and verify it comes back
  const owner = db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string }
  db.prepare('DELETE FROM calendar_feeds WHERE user_id = ?').run(owner.id)
  const restored = await apiJson<{
    ok: boolean
    importedFinanceAccounts: number
    importedFinanceTransactions: number
    importedCalendarFeeds: number
  }>('/api/backup/import', {
    method: 'POST',
    body: JSON.stringify(backupRes.body)
  })
  assert.equal(restored.status, 200)
  assert.equal(restored.body.ok, true)
  assert.equal(restored.body.importedCalendarFeeds, 1)
  assert.ok(restored.body.importedFinanceAccounts >= 3)
  assert.ok(restored.body.importedFinanceTransactions >= 5)

  // Cleanup temp folder on process exit
  process.on('exit', () => {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {}
  })
})
