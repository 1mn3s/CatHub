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
  assert.deepEqual(parseHash('#/gallery'), { section: 'gallery' })
  assert.equal(formatHash({ section: 'gallery' }), '#/gallery')
  assert.deepEqual(parseHash('#/plugins'), { section: 'plugins' })
  assert.deepEqual(parseHash('#/plugins/catpedia'), { section: 'plugin', pluginId: 'catpedia' })
  assert.deepEqual(parseHash('#/plugins/catdictionary?q=algoritmo'), {
    section: 'plugin',
    pluginId: 'catdictionary',
    query: 'algoritmo'
  })
  assert.deepEqual(parseHash('#/plugins/catlingua?tab=catdictionary&q=algoritmo'), {
    section: 'plugin',
    pluginId: 'catlingua',
    tab: 'catdictionary',
    query: 'algoritmo'
  })
  assert.equal(
    formatHash({ section: 'plugin', pluginId: 'catlingua', tab: 'catdictionary', query: 'algoritmo' }),
    '#/plugins/catlingua?tab=catdictionary&q=algoritmo'
  )
  assert.deepEqual(parseHash('#/plugins/../../evil'), { section: 'plugins' })
  assert.deepEqual(parseHash('#/calendar'), { section: 'calendar' })
  assert.deepEqual(parseHash('#/finance'), { section: 'finance' })
  assert.deepEqual(parseHash('#/drive-vault'), { section: 'drive-vault' })
  assert.deepEqual(parseHash('#/studies'), { section: 'studies', tab: 'dashboard' })
  assert.deepEqual(parseHash('#/studies?tab=plan'), { section: 'studies', tab: 'plan' })
  assert.deepEqual(parseHash('#/studies?tab=flashcards'), { section: 'studies', tab: 'flashcards' })
  for (const view of ['learning', 'exercises', 'import'] as const) {
    const route = { section: 'studies', tab: 'plan', view } as const
    assert.deepEqual(parseHash(formatHash(route)), route)
  }
  assert.deepEqual(parseHash('#/studies?tab=plan&view=unknown'), { section: 'studies', tab: 'plan' })
  assert.deepEqual(parseHash('#/unknown/route'), { section: 'library', pageId: null })

  assert.equal(formatHash({ section: 'library', pageId: 'p1' }), '#/library/p1')
  assert.equal(formatHash({ section: 'plan', view: 'learning' }), '#/plan?view=learning')
  assert.equal(formatHash({ section: 'flashcards' }), '#/flashcards')
  assert.equal(formatHash({ section: 'plugins' }), '#/plugins')
  assert.equal(formatHash({ section: 'calendar' }), '#/calendar')
  assert.equal(formatHash({ section: 'finance' }), '#/finance')
  assert.equal(formatHash({ section: 'drive-vault' }), '#/drive-vault')
  assert.equal(formatHash({ section: 'studies', tab: 'dashboard' }), '#/studies')
  assert.equal(formatHash({ section: 'studies', tab: 'plan' }), '#/studies?tab=plan')
  assert.equal(formatHash({ section: 'studies', tab: 'flashcards' }), '#/studies?tab=flashcards')
})
