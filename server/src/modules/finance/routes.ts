import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import * as service from './service.js'

export function financeRoutes() {
  const routes = new Hono<AppEnv>()

  routes.get('/finance/overview', (c) =>
    c.json(service.getOverview(c.get('userId'), c.req.query('month') || undefined))
  )

  routes.get('/finance/accounts', (c) =>
    c.json({ accounts: service.listAccounts(c.get('userId'), c.req.query('month') || undefined) })
  )
  routes.post('/finance/accounts', async (c) =>
    c.json({ account: service.createAccount(c.get('userId'), await c.req.json().catch(() => null)) }, 201)
  )
  routes.patch('/finance/accounts/:id', async (c) =>
    c.json({
      account: service.updateAccount(
        c.get('userId'),
        c.req.param('id'),
        await c.req.json().catch(() => null)
      )
    })
  )
  routes.delete('/finance/accounts/:id', (c) =>
    c.json(service.deleteAccount(c.get('userId'), c.req.param('id')))
  )

  routes.get('/finance/categories', (c) =>
    c.json({ categories: service.listCategories(c.get('userId')) })
  )
  routes.post('/finance/categories', async (c) =>
    c.json(
      { category: service.createCategory(c.get('userId'), await c.req.json().catch(() => null)) },
      201
    )
  )
  routes.delete('/finance/categories/:id', (c) =>
    c.json(service.deleteCategory(c.get('userId'), c.req.param('id')))
  )

  routes.get('/finance/transactions', (c) =>
    c.json({
      transactions: service.listTransactions(c.get('userId'), {
        month: c.req.query('month') || undefined,
        kind: c.req.query('kind') || undefined,
        accountId: c.req.query('accountId') || undefined,
        categoryId: c.req.query('categoryId') || undefined,
        status: c.req.query('status') || undefined,
        q: c.req.query('q') || undefined
      })
    })
  )
  routes.post('/finance/transactions', async (c) =>
    c.json(service.createTransaction(c.get('userId'), await c.req.json().catch(() => null)), 201)
  )
  routes.patch('/finance/transactions/:id', async (c) =>
    c.json({
      transaction: service.updateTransaction(
        c.get('userId'),
        c.req.param('id'),
        await c.req.json().catch(() => null)
      )
    })
  )
  routes.delete('/finance/transactions/:id', (c) =>
    c.json(
      service.deleteTransaction(
        c.get('userId'),
        c.req.param('id'),
        c.req.query('scope') === 'series' ? 'series' : 'single'
      )
    )
  )

  routes.get('/finance/budgets', (c) =>
    c.json({ budgets: service.listBudgets(c.get('userId'), c.req.query('month') || undefined) })
  )
  routes.put('/finance/budgets', async (c) =>
    c.json({ budget: service.upsertBudget(c.get('userId'), await c.req.json().catch(() => null)) })
  )
  routes.delete('/finance/budgets/:id', (c) =>
    c.json(service.deleteBudget(c.get('userId'), c.req.param('id')))
  )

  routes.get('/finance/goals', (c) => c.json({ goals: service.listGoals(c.get('userId')) }))
  routes.post('/finance/goals', async (c) =>
    c.json({ goal: service.createGoal(c.get('userId'), await c.req.json().catch(() => null)) }, 201)
  )
  routes.post('/finance/goals/:id/contribute', async (c) =>
    c.json({
      goal: service.contributeGoal(
        c.get('userId'),
        c.req.param('id'),
        await c.req.json().catch(() => null)
      )
    })
  )
  routes.delete('/finance/goals/:id', (c) =>
    c.json(service.deleteGoal(c.get('userId'), c.req.param('id')))
  )

  return routes
}
