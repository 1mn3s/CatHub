import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { FileWorkspace } from './modules/local-workspace/files.js'
import { LocalWorkspaceService, LEASE_MS } from './modules/local-workspace/service.js'
import {
  calendarDays,
  consistency,
  dailyTotals,
  defaultLayout,
  defaultPreferences,
  intensity,
  splitInterval
} from './modules/local-workspace/model.js'

async function fixture(
  work: (
    service: LocalWorkspaceService,
    tick: (delta: number) => void,
    base: string
  ) => Promise<void>
) {
  const base = mkdtempSync(join(tmpdir(), 'cathub-local-tests-'))
  let now = Date.parse('2026-12-31T23:59:00Z')
  try {
    await work(
      new LocalWorkspaceService(new FileWorkspace(base, 'user-a'), () => now),
      (delta) => {
        now += delta
      },
      base
    )
  } finally {
    assert.ok(resolve(base).startsWith(resolve(tmpdir()) + sep + 'cathub-local-tests-'))
    rmSync(base, { recursive: true, force: true })
  }
}
const start = {
  requestId: 'session-a',
  clientToken: 'client-a',
  source: 'timer',
  subjectId: 'math',
  subjectTitle: 'Matemática',
  documentId: 'doc-a',
  documentTitle: 'Álgebra'
}
test('local workspace: open is not study; pause/resume, midnight/year, exact time and idempotent finish', async () =>
  fixture(async (service, tick) => {
    assert.deepEqual((await service.snapshot()).sessions, [])
    assert.equal((await service.snapshot()).runtime, null)
    await service.command('start', start)
    tick(30000)
    await service.command('heartbeat', { clientToken: 'client-a', sessionId: 'session-a' })
    tick(10000)
    await service.command('pause', { clientToken: 'client-a', sessionId: 'session-a' })
    tick(30000)
    await service.command('heartbeat', { clientToken: 'client-a', sessionId: 'session-a' })
    tick(30000)
    await service.command('resume', { clientToken: 'client-a', sessionId: 'session-a' })
    tick(20000)
    await service.command('finish', { clientToken: 'client-a', sessionId: 'session-a' })
    await service.command('finish', { clientToken: 'client-a', sessionId: 'session-a' })
    const snapshot = await service.snapshot()
    assert.equal(snapshot.sessions.length, 1)
    assert.equal(snapshot.sessions[0].durationMs, 60000)
    assert.equal(snapshot.sessions[0].intervals.length, 2)
    assert.deepEqual(dailyTotals(snapshot.sessions, 'UTC'), {
      '2026-12-31': 40000,
      '2027-01-01': 20000
    })
  }))
test('local workspace: concurrent clients cannot count twice; process restart recovers only checkpointed time', async () =>
  fixture(async (service, tick, base) => {
    const second = new LocalWorkspaceService(new FileWorkspace(base, 'user-a'), service.now)
    const result = await Promise.allSettled([
      service.command('start', start),
      second.command('start', { ...start, requestId: 'session-b', clientToken: 'client-b' })
    ])
    assert.equal(result.filter((entry) => entry.status === 'fulfilled').length, 1)
    const active = (await service.snapshot()).runtime!
    await assert.rejects(
      service.command('pause', { sessionId: active.id, clientToken: 'third-client' }),
      /outra aba/
    )
    tick(20000)
    await service.command('heartbeat', { sessionId: active.id, clientToken: active.clientToken })
    tick(LEASE_MS + 1)
    const recovered = await new LocalWorkspaceService(
      new FileWorkspace(base, 'user-a'),
      service.now
    ).snapshot()
    assert.equal(recovered.runtime, null)
    assert.equal(recovered.recovered, true)
    assert.equal(recovered.sessions[0].durationMs, 20000)
    assert.equal(recovered.sessions[0].status, 'interrupted')
    assert.equal((await service.snapshot()).sessions.length, 1)
    assert.equal(
      (await new LocalWorkspaceService(new FileWorkspace(base, 'user-b'), service.now).snapshot())
        .sessions.length,
      0
    )
  }))
test('local workspace: idle cutoff, Pomodoro target and explicit opt-in for editing', async () =>
  fixture(async (service, tick) => {
    await service.configure('preferences', { ...defaultPreferences(), idleMinutes: 1 })
    await assert.rejects(service.command('start', { ...start, source: 'editor' }), /desativado/)
    await service.command('start', start)
    tick(30000)
    await service.command('heartbeat', { sessionId: 'session-a', clientToken: 'client-a' })
    tick(30000)
    await service.command('heartbeat', { sessionId: 'session-a', clientToken: 'client-a' })
    tick(10000)
    await service.command('heartbeat', { sessionId: 'session-a', clientToken: 'client-a' })
    assert.equal((await service.snapshot()).runtime?.status, 'paused')
    assert.equal((await service.snapshot()).runtime?.durationMs, 60000)
    await service.command('finish', { sessionId: 'session-a', clientToken: 'client-a' })
    await service.command('start', {
      ...start,
      requestId: 'pomodoro-a',
      source: 'pomodoro',
      minutes: 1
    })
    tick(30000)
    await service.command('heartbeat', {
      sessionId: 'pomodoro-a',
      clientToken: 'client-a',
      lastActivityAt: new Date(service.now()).toISOString()
    })
    tick(30000)
    await service.command('heartbeat', {
      sessionId: 'pomodoro-a',
      clientToken: 'client-a',
      lastActivityAt: new Date(service.now()).toISOString()
    })
    const snapshot = await service.snapshot()
    assert.equal(snapshot.runtime, null)
    assert.equal(snapshot.sessions.find((entry) => entry.id === 'pomodoro-a')?.durationMs, 60000)
  }))
test('local workspace: manual correction, conflicts, duplicate requests, safe preferences and backup', async () =>
  fixture(async (service) => {
    const input = {
      requestId: 'manual-a',
      startedAt: '2026-12-30T12:00Z',
      endedAt: '2026-12-30T13:00Z',
      subjectId: 'math',
      subjectTitle: 'Matemática'
    }
    await service.manual(input)
    await service.manual(input)
    assert.equal((await service.snapshot()).sessions.length, 1)
    await assert.rejects(service.manual({ ...input, requestId: 'manual-b' }), /sobrepõe/)
    await service.manual({ ...input, id: 'manual-a', revision: 1, endedAt: '2026-12-30T12:30Z' })
    await assert.rejects(service.manual({ ...input, id: 'manual-a', revision: 1 }), /outra aba/)
    assert.equal((await service.snapshot()).sessions[0].durationMs, 1800000)
    const layout = defaultLayout()
    layout.widgets.reverse()
    layout.widgets[0].visible = false
    await service.configure('layout', layout)
    await assert.rejects(service.configure('layout', layout), /outra aba/)
    await assert.rejects(
      service.configure('preferences', { ...defaultPreferences(), timezone: 'invalid' }),
      /Fuso/
    )
    await service.task({ title: 'Revisar álgebra', date: '2027-01-01' })
    const snapshot = await service.snapshot()
    assert.equal(snapshot.layout.widgets[0].visible, false)
    assert.equal(snapshot.tasks.length, 1)
    const backup = await service.backup()
    assert.equal(backup.version, 1)
    assert.ok(backup.files['learning/sessions/2026.jsonl'].includes('manual-a'))
    assert.equal(service.store.read<any>('layout/dashboard.json.bak', null), null)
  }))
test('local workspace: failed atomic replacement keeps original; corruption and path traversal never overwrite records', async () =>
  fixture(async (_service, _tick, base) => {
    let fail = false
    const store = new FileWorkspace(base, 'atomic', () => {
      if (fail) throw Error('Simulated interruption before rename')
    })
    await store.transaction(() => store.write('atomic-test.json', { goal: 30 }))
    fail = true
    await assert.rejects(
      store.transaction(() => store.write('atomic-test.json', { goal: 90 })),
      /Simulated/
    )
    assert.deepEqual(store.read('atomic-test.json', {}), { goal: 30 })
    assert.throws(() => store.text('../outside'), /Caminho/)
    assert.throws(() => store.text('C:/outside'), /Caminho/)
    const unsafe = join(base, 'outside')
    mkdirSync(unsafe)
    symlinkSync(
      unsafe,
      join(store.root, 'escape'),
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    assert.throws(() => store.text('escape/data.json'), /simbólicos/)
    fail = false
    await store.transaction(() => store.writeText('learning/sessions/2026.jsonl', '{invalid'))
    const service = new LocalWorkspaceService(store)
    await assert.rejects(service.snapshot(), /Histórico inválido/)
    assert.equal(store.text('learning/sessions/2026.jsonl'), '{invalid')
  }))
test('calendar: leap years, timezone, DST, fractional time, filters and streaks use real dates', () => {
  assert.equal(calendarDays(2024).length, 366)
  assert.equal(calendarDays(2026).length, 365)
  assert.equal(new Set(calendarDays(2028)).size, 366)
  assert.deepEqual(
    splitInterval({ start: '2026-01-01T02:30Z', end: '2026-01-01T03:30Z' }, 'America/Sao_Paulo'),
    [
      { date: '2025-12-31', milliseconds: 1800000 },
      { date: '2026-01-01', milliseconds: 1800000 }
    ]
  )
  assert.deepEqual(
    splitInterval({ start: '2024-03-10T05:00Z', end: '2024-03-11T04:00Z' }, 'America/New_York'),
    [{ date: '2024-03-10', milliseconds: 23 * 3600000 }]
  )
  assert.deepEqual(
    splitInterval({ start: '2024-11-03T04:00Z', end: '2024-11-04T05:00Z' }, 'America/New_York'),
    [{ date: '2024-11-03', milliseconds: 25 * 3600000 }]
  )
  for (const [minutes, level] of [
    [0, 0],
    [1, 1],
    [49, 1],
    [50, 2],
    [99, 2],
    [100, 3],
    [149, 3],
    [150, 4]
  ])
    assert.equal(intensity(minutes * 60000), level)
  assert.deepEqual(
    consistency({ '2026-12-30': 1, '2026-12-31': 1, '2027-01-01': 1 }, '2027-01-02'),
    { current: 3, best: 3, activeDays: 3 }
  )
  assert.deepEqual(
    dailyTotals(
      [
        {
          subjectId: 'other',
          intervals: [{ start: '2026-01-01T00:00Z', end: '2026-01-01T01:00Z' }]
        }
      ] as any,
      'UTC',
      'math'
    ),
    {}
  )
})
