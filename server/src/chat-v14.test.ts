import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import Database from 'better-sqlite3'
import { migrate } from './persistence/migrations/index.js'
import { ChatRepository } from './modules/chat/repository.js'
import { ChatService } from './modules/chat/service.js'
import { defaultProfile } from './modules/chat/model-profile.js'
import type { ProviderAdapter, AISettings, ChatInput } from './modules/ai/types.js'

test('V1.4 shared preferences: captured generation, necessary revocation, profile restart and owner isolation', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cat-v14-config-')), file = join(directory, 'test.sqlite')
  const previous = process.env.CATSTUDY_AI_ENDPOINTS
  const endpoint = 'http://127.0.0.1:31234'; process.env.CATSTUDY_AI_ENDPOINTS = endpoint
  let release = () => {}, captured: { settings: AISettings; input: ChatInput } | null = null
  const adapter: ProviderAdapter = { id: 'fixture',
    models: async () => [{ name: 'fixture:a', size: 1000 }, { name: 'fixture:b', size: 1000 }],
    details: async () => ({ thinkingValues: [false, true], thinkingDefault: false, contextLength: 16384, kvBytesPerToken: null }),
    async *generate(settings, input) {
      captured = { settings, input }
      const wait = new Promise<void>((resolve) => { release = resolve })
      yield 'start '; await wait; yield 'finish'
    } }
  let db = new Database(file); db.pragma('foreign_keys=ON'); migrate(db)
  db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u', 'v14', 'hash', 'date')
  db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other', 'v14-other', 'hash', 'date')
  let repo = new ChatRepository(db), service = new ChatService(repo, adapter)
  const settings = { mode: 'LOCAL_SERVER', endpoint, model: 'fixture:a', consent: true, persistenceEnabled: true }
  service.configure('u', settings)
  const profile = { ...defaultProfile(), thinking: 'off', contextTokens: 8192, ramGiB: 8, resourcesConfirmed: true }
  async function start(storage: 'persistent' | 'temporary') {
    const conversation = service.create('u', { title: storage, model: 'fixture:a', storage })
    const operation = service.start('u', conversation.id, { requestId: randomUUID(), content: 'Test preference changes', consent: true })
    const iterator = operation.output[Symbol.asyncIterator]()
    assert.equal((await iterator.next()).value.type, 'start')
    assert.equal((await iterator.next()).value.type, 'token')
    return { conversation, operation, iterator }
  }
  try {
    await t.test('default and profile changes apply next send without cancelling or changing the active conversation model', async () => {
      const { conversation, operation, iterator } = await start('persistent')
      service.configure('u', { ...settings, model: 'fixture:b' })
      await service.saveProfile('u', { model: 'fixture:a', profile }, AbortSignal.timeout(1000))
      assert.equal(operation.signal.aborted, false)
      assert.equal(repo.get('u', conversation.id).conversation.model, 'fixture:a')
      assert.equal(captured!.settings.model, 'fixture:a')
      assert.equal(captured!.input.runtimeOptions?.contextTokens, 4096)
      assert.equal(repo.settings('u').model, 'fixture:b')
      release(); const events = []
      while (true) { const value = await iterator.next(); if (value.done) break; events.push(value.value) }
      assert.equal(events.at(-1)?.type, 'done')
      assert.equal(repo.get('u', conversation.id).messages.at(-1)?.content, 'start finish')
    })
    await t.test('revoking persistence cancels a persistent generation', async () => {
      const { operation, iterator, conversation } = await start('persistent')
      service.configure('u', { ...settings, persistenceEnabled: false })
      assert.equal(operation.signal.aborted, true)
      release(); const events = []
      while (true) { const value = await iterator.next(); if (value.done) break; events.push(value.value) }
      assert.equal(events.at(-1)?.type, 'error')
      assert.equal(repo.get('u', conversation.id).messages.length, 1)
    })
    await t.test('temporary generation survives persistence preference changes; OFF still cancels', async () => {
      service.configure('u', settings)
      const first = await start('temporary')
      service.configure('u', { ...settings, persistenceEnabled: false })
      assert.equal(first.operation.signal.aborted, false)
      release(); while (!(await first.iterator.next()).done) { /* drain */ }
      const second = await start('temporary')
      service.configure('u', { mode: 'OFF', persistenceEnabled: false })
      assert.equal(second.operation.signal.aborted, true)
      release(); while (!(await second.iterator.next()).done) { /* drain */ }
    })
    await t.test('same profile/default survives close/reopen; another owner keeps independent preferences', async () => {
      service.configure('u', { ...settings, model: 'fixture:b' })
      db.close(); db = new Database(file); db.pragma('foreign_keys=ON'); migrate(db)
      repo = new ChatRepository(db); service = new ChatService(repo, adapter)
      assert.equal(repo.settings('u').model, 'fixture:b')
      assert.deepEqual(repo.modelProfile('u', endpoint, 'fixture:a'), profile)
      assert.equal(repo.modelProfile('other', endpoint, 'fixture:a').thinking, 'auto')
      assert.equal(repo.settings('other').mode, 'OFF')
      assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
    })
  } finally {
    release(); db.close()
    if (previous === undefined) delete process.env.CATSTUDY_AI_ENDPOINTS; else process.env.CATSTUDY_AI_ENDPOINTS = previous
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cat-v14-config-'))
    rmSync(directory, { recursive: true, force: true })
  }
})
