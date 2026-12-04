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

test('enqueueLazy serializa conteúdo apenas no flush e notifica estado uma vez', async () => {
  let serializeCalls = 0
  let draftText = 'v1'
  const states: string[] = []
  const writes: Partial<Draft>[] = []
  const queue = new SaveQueue<Draft, void>({
    delay: 10000,
    persist: async (_id, patch) => {
      writes.push(patch)
    },
    saved: () => {},
    state: (_id, state) => states.push(state),
    error: () => {}
  })
  try {
    const getter = () => {
      serializeCalls++
      return { content: draftText }
    }
    queue.enqueueLazy('a', getter)
    draftText = 'v2'
    queue.enqueueLazy('a', getter)
    draftText = 'v3'
    queue.enqueueLazy('a', getter)
    assert.equal(serializeCalls, 0)
    assert.equal(queue.hasUnsaved(), true)
    assert.deepEqual(states, ['saving'])
    assert.equal(await queue.flush('a'), true)
    assert.equal(serializeCalls, 1)
    assert.deepEqual(writes, [{ content: 'v3' }])
    assert.deepEqual(states, ['saving', 'saved'])
    assert.equal(queue.hasUnsaved(), false)
  } finally {
    queue.dispose()
  }
})


test('persiste rascunhos duráveis em falha/pagehide e limpa após flush bem-sucedido', async () => {
  const stored = new Map<string, { id: string; patch: Partial<Draft>; savedAt: number }>()
  const draftStore = {
    saveDraft(id: string, patch: Partial<Draft>) {
      const prev = stored.get(id)
      stored.set(id, { id, patch: { ...(prev?.patch || {}), ...patch }, savedAt: Date.now() })
    },
    async loadDraft(id: string) {
      return stored.get(id) ?? null
    },
    async listDrafts() {
      return [...stored.values()]
    },
    deleteDraft(id: string) {
      stored.delete(id)
    }
  }

  let failNext = true
  const queue = new SaveQueue<Draft, void>({
    delay: 10000,
    draftDelay: 10000,
    draftStore,
    persist: async () => {
      if (failNext) throw new Error('network down')
    },
    saved: () => {},
    state: () => {},
    error: () => {}
  })

  try {
    // Lazy edit persisted immediately on pagehide/visibilitychange
    queue.enqueueLazy('p1', () => ({ content: 'Conteúdo em rascunho' }))
    queue.persistDraftsNow()
    assert.deepEqual(stored.get('p1')?.patch, { content: 'Conteúdo em rascunho' })

    // Failed flush keeps merged draft durably stored and flushAll returns false
    queue.enqueue('p1', { title: 'Título novo' })
    assert.equal(await queue.flushAll(), false)
    assert.deepEqual(stored.get('p1')?.patch, {
      content: 'Conteúdo em rascunho',
      title: 'Título novo'
    })

    // Successful flush clears durable draft
    failNext = false
    assert.equal(await queue.flushAll(), true)
    assert.equal(stored.has('p1'), false)
  } finally {
    queue.dispose()
  }
})
