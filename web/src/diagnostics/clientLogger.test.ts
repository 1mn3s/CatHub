import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import {
  disposeAllActiveWorkers,
  getActiveWorkerSummary,
  registerActiveWorker,
  registerShutdownFlushHandler,
  runShutdownPersistenceFlush
} from './clientLogger'

test('active worker registry tracks counts by kind and disposes idempotently', () => {
  disposeAllActiveWorkers()
  let spellDisposed = 0
  let graphDisposed = 0

  const unregSpell = registerActiveWorker('spelling-hunspell-wasm', () => {
    spellDisposed += 1
  })
  const unregGraph = registerActiveWorker('graph-layout', () => {
    graphDisposed += 1
  })

  assert.deepEqual(getActiveWorkerSummary(), {
    total: 2,
    byKind: { 'spelling-hunspell-wasm': 1, 'graph-layout': 1 }
  })

  unregGraph()
  assert.deepEqual(getActiveWorkerSummary(), {
    total: 1,
    byKind: { 'spelling-hunspell-wasm': 1 }
  })

  const disposed = disposeAllActiveWorkers()
  assert.equal(disposed, 1)
  assert.equal(spellDisposed, 1)
  assert.equal(graphDisposed, 0)
  assert.deepEqual(getActiveWorkerSummary(), { total: 0, byKind: {} })

  // Unregistering after disposal and calling dispose again are safe no-ops
  unregSpell()
  assert.equal(disposeAllActiveWorkers(), 0)
  assert.equal(spellDisposed, 1)
})

test('runShutdownPersistenceFlush flushes persistence before disposing active workers', async () => {
  disposeAllActiveWorkers()
  const events: string[] = []
  const origFetch = globalThis.fetch

  globalThis.fetch = (async () => {
    events.push('flush-ack')
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }) as typeof fetch

  const unregisterFlush = registerShutdownFlushHandler(async () => {
    events.push('flush-saves')
    return { ok: true, unsavedCount: 0, draftsPersisted: true, reason: 'flushed' }
  })
  registerActiveWorker('spelling-hunspell-wasm', () => {
    events.push('dispose-worker')
  })

  try {
    const res = await runShutdownPersistenceFlush('flush_test_123456')
    assert.equal(res.ok, true)
    assert.deepEqual(events, ['flush-saves', 'flush-ack', 'dispose-worker'])
    assert.equal(getActiveWorkerSummary().total, 0)
  } finally {
    unregisterFlush()
    globalThis.fetch = origFetch
    disposeAllActiveWorkers()
  }
})

test('worker modules register with clientLogger and avoid per-keystroke worker churn', () => {
  const root = resolve(process.cwd(), 'web/src')
  const spell = readFileSync(resolve(root, 'features/library/BilingualSpellcheck.ts'), 'utf8')
  const graph = readFileSync(resolve(root, 'features/graph/KnowledgeGraph.tsx'), 'utf8')
  const ocr = readFileSync(resolve(root, 'features/ocr/ocrEngine.ts'), 'utf8')
  const math = readFileSync(resolve(root, 'features/library/AdvancedBlocks.tsx'), 'utf8')

  assert.match(spell, /registerActiveWorker\('spelling-hunspell-wasm',\s*disposeSpellcheckWorker\)/)
  assert.match(graph, /registerActiveWorker\('graph-layout'/)
  assert.match(graph, /debouncedSearch/)
  assert.match(graph, /layoutWorkerRef/)
  assert.match(ocr, /registerActiveWorker\('pdfjs'/)
  assert.match(ocr, /registerActiveWorker\('tesseract-ocr'/)
  assert.match(ocr, /terminateOnce/)
  assert.match(math, /cancelAnimationFrame\(focusRafRef\.current\)/)
})
