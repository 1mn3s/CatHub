import assert from 'node:assert/strict'
import test from 'node:test'
import type { Page } from '../../types'
import { acceptsPage, PageCache, replaceDocument } from './pageCache'

const page = (id: string, text = '') => ({
  id, title: id, content: { type: 'doc', content: [{ type: 'text', text }] }, plainText: text, version: 3
}) as Page

test('page cache evicts least recently read documents and refreshes updates', () => {
  const cache = new PageCache(2)
  cache.set('a', page('a')).set('b', page('b'))
  cache.get('a')
  cache.set('c', page('c'))
  assert.equal(cache.has('b'), false)
  assert.equal(cache.get('a')?.version, 3)
  cache.set('a', page('a', 'updated'))
  cache.set('d', page('d'))
  assert.equal(cache.has('c'), false)
  assert.equal(cache.get('a')?.plainText, 'updated')
})

test('page cache bounds content memory, skips oversized docs, and resets accounting', () => {
  const cache = new PageCache(12, 2000)
  cache.set('a', page('a', 'x'.repeat(200)))
  cache.set('b', page('b', 'x'.repeat(200)))
  assert.equal(cache.size, 1)
  assert.equal(cache.has('b'), true)
  cache.set('huge', page('huge', 'x'.repeat(1000)))
  assert.equal(cache.has('huge'), false)
  assert.equal(cache.has('b'), true)
  cache.clear()
  cache.set('a', page('a', 'x'.repeat(200)))
  assert.equal(cache.size, 1)
  cache.delete('a')
  cache.set('b', page('b', 'x'.repeat(200)))
  assert.equal(cache.size, 1)
})

test('SWR and sync cannot regress the base or replace pending edits', () => {
  assert.equal(acceptsPage(page('a'), 4, false), false)
  assert.equal(acceptsPage(page('a'), 2, true), false)
  assert.equal(acceptsPage(page('b'), 2, false), true)
  assert.equal(acceptsPage({ ...page('b'), version: undefined }, 3, false), false)
})

test('only a confirmed content replacement resets the editor of that document', () => {
  const initial = { ...page('a', 'local'), editorEpoch: 5 }
  const metadata = replaceDocument(initial, { ...page('a', 'local'), title: 'renamed', version: 4 })
  assert.equal(metadata.editorEpoch, 5)
  const incoming = replaceDocument(metadata, { ...page('a', 'remote'), version: 5 })
  assert.equal(incoming.editorEpoch, 6)
  assert.equal(replaceDocument(incoming, incoming).editorEpoch, 6)
  assert.equal(replaceDocument(incoming, page('b')).editorEpoch, undefined)
})
