import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const directory = mkdtempSync(join(tmpdir(), 'cathub-finance-validation-'))
process.env.DATA_DIR = directory
process.env.CATSTUDY_MODE = 'AUTHENTICATED'
process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
const { createApp } = await import('./app.js')
const { db } = await import('./persistence/connection.js')
const finance = await import('./modules/finance/service.js')
const app = createApp()
const setup = await app.request('/api/auth/setup', {
  method: 'POST',
  headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'finance-owner', password: 'strong-password-123' })
})
assert.equal(setup.status, 201)
const cookie = setup.headers.get('set-cookie')!.split(';')[0]
const owner = (db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string }).id
db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run('other-owner', 'Other', 'hash', new Date().toISOString())
const account = finance.listAccounts(owner)[0]
const otherAccount = finance.listAccounts('other-owner')[0]
const otherCategory = finance.listCategories('other-owner')[0]

after(() => {
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

async function request(path: string, body: Record<string, unknown>, method = 'POST') {
  return app.request('/api/finance/' + path, {
    method,
    headers: { cookie, origin: 'http://localhost:5173', 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
}

function transaction(overrides: Record<string, unknown> = {}) {
  return { accountId: account.id, kind: 'expense', description: 'Teste', amountCents: 100, occurredOn: '2028-02-29', ...overrides }
}

test('finance edits reject foreign references and preserve the original transaction and balances', async () => {
  const { transactions: [tx] } = finance.createTransaction(owner, transaction())
  const before = finance.listAccounts(owner)[0].currentBalanceCents
  for (const change of [{ accountId: otherAccount.id }, { categoryId: otherCategory.id }, { accountId: 'missing' }, { categoryId: 'missing' }]) {
    const response = await request(`transactions/${tx.id}`, change, 'PATCH')
    assert.equal(response.status, 400)
    assert.deepEqual(finance.listTransactions(owner).find((item) => item.id === tx.id), tx)
  }
  assert.equal(finance.listAccounts(owner)[0].currentBalanceCents, before)
  assert.equal(finance.listAccounts('other-owner')[0].currentBalanceCents, 0)
  const transfer = finance.createTransaction(owner, transaction({ kind: 'transfer', targetAccountId: finance.createAccount(owner, { name: 'Destino' }).id })).transactions[0]
  assert.equal((await request(`transactions/${transfer.id}`, { accountId: transfer.targetAccountId }, 'PATCH')).status, 400)
  assert.equal((await request(`transactions/${tx.id}`, { status: 'pending', categoryId: null }, 'PATCH')).status, 200)
})

test('finance rejects impossible dates, unsafe amounts and zero-cent installments before writing', async () => {
  const before = finance.listTransactions(owner).length
  for (const occurredOn of ['2026-02-29', '2026-04-31', '2026-13-01', '2026-00-01', '2026-11-00', 'invalid']) {
    assert.equal((await request('transactions', transaction({ occurredOn }))).status, 400)
  }
  assert.equal((await request('transactions', transaction({ amountCents: 1, installments: 2 }))).status, 400)
  assert.equal((await request('transactions', transaction({ amountCents: Number.MAX_SAFE_INTEGER + 1 }))).status, 400)
  assert.equal(finance.listTransactions(owner).length, before)
  const tx = finance.createTransaction(owner, transaction()).transactions[0]
  assert.equal((await request(`transactions/${tx.id}`, { occurredOn: '2026-02-30' }, 'PATCH')).status, 400)
  assert.equal(finance.listTransactions(owner).find((item) => item.id === tx.id)!.occurredOn, '2028-02-29')
  assert.equal((await app.request('/api/finance/overview?month=2026-13', { headers: { cookie } })).status, 400)
  const installments = finance.createTransaction(owner, transaction({ amountCents: 100, installments: 3, occurredOn: '2028-01-31' })).transactions
  assert.deepEqual(installments.map((item) => item.occurredOn), ['2028-01-31', '2028-02-29', '2028-03-31'])
  assert.equal(installments.reduce((sum, item) => sum + item.amountCents, 0), 100)
})
