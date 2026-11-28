import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatHash, parseHash } from './router.js'

test('router parses and formats all application routes safely', () => {
  assert.deepEqual(parseHash(''), { section: 'library', pageId: null })
  assert.deepEqual(parseHash('#/library'), { section: 'library', pageId: null })
  assert.deepEqual(parseHash('#/library/abc-123'), { section: 'library', pageId: 'abc-123' })
  assert.deepEqual(parseHash('#/library/../../evil'), { section: 'library', pageId: null })
  assert.deepEqual(parseHash('#/plan'), { section: 'plan', view: 'overview' })
  assert.deepEqual(parseHash('#/plan?view=exercises'), { section: 'plan', view: 'exercises' })
  assert.deepEqual(parseHash('#/plan?view=unknown'), { section: 'plan', view: 'overview' })
  assert.deepEqual(parseHash('#/plan/items/item-42'), {
    section: 'plan',
    view: 'overview',
    itemId: 'item-42'
  })
  assert.deepEqual(parseHash('#/dashboard'), { section: 'dashboard' })
  assert.deepEqual(parseHash('#/chat'), { section: 'chat' })
  assert.deepEqual(parseHash('#/flashcards'), { section: 'flashcards' })
  assert.deepEqual(parseHash('#/graph'), { section: 'graph' })
  assert.deepEqual(parseHash('#/unknown/route'), { section: 'library', pageId: null })

  assert.equal(formatHash({ section: 'library', pageId: 'p1' }), '#/library/p1')
  assert.equal(formatHash({ section: 'plan', view: 'learning' }), '#/plan?view=learning')
  assert.equal(formatHash({ section: 'flashcards' }), '#/flashcards')
})
