import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SaveQueue } from './saveQueue'

type Draft = { title: string; content: string }
function deferred() {
  let resolve!: () => void, reject!: (error: Error) => void
  const promise = new Promise<void>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
test('falha durante gravação preserva campos antigos e edições mais novas', async () => {
  const first = deferred(),
    writes: Partial<Draft>[] = [],
    states: string[] = []
  const queue = new SaveQueue<Draft, void>({
    delay: 10000,
    persist: async (_id, patch) => {
      writes.push(patch)
      if (writes.length === 1) await first.promise
    },
    saved: () => {},
    state: (_id, state) => states.push(state),
    error: () => {}
  })
  try {
    queue.enqueue('a', { title: 'Antigo', content: 'Preservar conteúdo' })
    const saving = queue.flush('a')
    queue.enqueue('a', { title: 'Mais recente' })
    assert.equal(queue.hasUnsaved(), true)
    first.reject(new Error('offline'))
    assert.equal(await saving, false)
    assert.equal(states.at(-1), 'error')
    assert.equal(await queue.flushAll(), true)
    assert.deepEqual(writes[1], { title: 'Mais recente', content: 'Preservar conteúdo' })
    assert.equal(queue.hasUnsaved(), false)
  } finally {
    queue.dispose()
  }
})
test('navegação aguarda as edições que chegaram durante a requisição', async () => {
  const first = deferred(),
    writes: Partial<Draft>[] = []
  let parallel = 0,
    max = 0
  const queue = new SaveQueue<Draft, void>({
    delay: 10000,
    persist: async (_id, patch) => {
      max = Math.max(max, ++parallel)
      writes.push(patch)
      if (writes.length === 1) await first.promise
      parallel--
    },
    saved: () => {},
    state: () => {},
    error: () => {}
  })
  try {
    queue.enqueue('a', { content: 'Primeiro' })
    const saving = queue.flush('a'),
      navigation = queue.flushAll()
    queue.enqueue('a', { content: 'Último' })
    first.resolve()
    assert.equal(await saving, true)
    assert.equal(await navigation, true)
    assert.equal(max, 1)
    assert.deepEqual(writes, [{ content: 'Primeiro' }, { content: 'Último' }])
  } finally {
    queue.dispose()
  }
})
