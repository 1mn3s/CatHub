import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { scheduleReview } from './modules/flashcards/sm2.js'

test('SM-2 scheduler computes intervals, lapses and ease floor accurately', () => {
  const base = Date.parse('2026-11-27T12:00:00.000Z')
  const r1 = scheduleReview({ easeFactor: 2.5, intervalDays: 0, repetitions: 0, lapses: 0 }, 3, base)
  assert.equal(r1.intervalDays, 1)
  assert.equal(r1.repetitions, 1)

  const r2 = scheduleReview(r1, 3, base)
  assert.equal(r2.intervalDays, 6)
  assert.equal(r2.repetitions, 2)

  const r3 = scheduleReview(r2, 4, base)
  assert.ok(r3.intervalDays > 6)
  assert.ok(r3.easeFactor > 2.5)

  const lapse = scheduleReview(r3, 1, base)
  assert.equal(lapse.intervalDays, 0)
  assert.equal(lapse.repetitions, 0)
  assert.equal(lapse.lapses, 1)
  assert.equal(Date.parse(lapse.dueAt), base + 10 * 60 * 1000)

  const floor = scheduleReview({ easeFactor: 1.3, intervalDays: 2, repetitions: 1, lapses: 2 }, 1, base)
  assert.equal(floor.easeFactor, 1.3)
})

test('flashcards API CRUD, review flow and stats', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'catstudy-flashcards-test-'))
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const app = createApp()
  let cookie = ''

  const req = (path: string, method = 'GET', data?: unknown) =>
    app.request(`/api${path}`, {
      method,
      headers: {
        origin: 'http://localhost:5173',
        ...(cookie ? { cookie } : {}),
        ...(data !== undefined ? { 'content-type': 'application/json' } : {})
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {})
    })

  try {
    const setup = await req('/auth/setup', 'POST', {
      username: 'fc-user',
      password: 'fc-password-123'
    })
    assert.equal(setup.status, 201)
    cookie = setup.headers.get('set-cookie')!.split(';')[0]

    const created = await req('/flashcards', 'POST', {
      deck: 'Redes',
      cardType: 'basic',
      front: 'Qual camada do modelo OSI trata roteamento IP?',
      back: 'Camada 3 (Rede)'
    })
    assert.equal(created.status, 201)
    const card = (await created.json()).card
    assert.equal(card.deck, 'Redes')

    const cloze = await req('/flashcards', 'POST', {
      deck: 'Redes',
      cardType: 'cloze',
      front: 'O protocolo {{c1::OSPF}} usa o algoritmo de {{c2::Dijkstra}}.',
      back: 'Link-state'
    })
    assert.equal(cloze.status, 201)

    const statsBefore = await (await req('/flashcards/stats')).json()
    assert.equal(statsBefore.total, 2)
    assert.equal(statsBefore.due, 2)

    const reviewed = await req(`/flashcards/${card.id}/review`, 'POST', { rating: 3 })
    assert.equal(reviewed.status, 200)
    const revBody = await reviewed.json()
    assert.equal(revBody.card.intervalDays, 1)

    const statsAfter = await (await req('/flashcards/stats')).json()
    assert.equal(statsAfter.due, 1)
    assert.equal(statsAfter.reviewedToday, 1)

    // Backup export includes flashcards and import restores them
    const backupRes = await req('/backup')
    assert.equal(backupRes.status, 200)
    const backupPayload = await backupRes.json()
    assert.equal(backupPayload.flashcards.length, 2)
    const importRes = await req('/backup/import', 'POST', backupPayload)
    assert.equal(importRes.status, 200)
    const importBody = await importRes.json()
    assert.equal(importBody.importedFlashcards, 2)
    const statsAfterImport = await (await req('/flashcards/stats')).json()
    assert.equal(statsAfterImport.total, 4)

    // Batch import with duplicate skipping
    const batch1 = await req('/flashcards/batch', 'POST', {
      skipDuplicates: true,
      cards: [
        { deck: 'Redes', cardType: 'basic', front: 'Qual camada do modelo OSI trata roteamento IP?', back: 'Camada 3' },
        { deck: 'SO', cardType: 'basic', front: 'O que é deadlock?', back: 'Bloqueio mútuo de processos' },
        { deck: 'SO', cardType: 'cloze', front: 'A troca de processo pela CPU chama-se {{c1::context switch}}.', back: '' }
      ]
    })
    assert.equal(batch1.status, 201)
    const batchBody = await batch1.json()
    assert.equal(batchBody.created, 2)
    assert.equal(batchBody.skipped, 1)

    assert.equal((await req(`/flashcards/${card.id}`, 'DELETE')).status, 200)
    assert.equal((await req(`/flashcards/${card.id}`, 'DELETE')).status, 404)
  } finally {
    db.close()
    assert.ok(
      resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
        directory.includes('catstudy-flashcards-test-')
    )
    rmSync(directory, { recursive: true, force: true })
  }
})
