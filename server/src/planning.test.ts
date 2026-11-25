import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { FileWorkspace } from './modules/local-workspace/files.js'
import {
  PlanningPresentationService,
  defaultPresentation
} from './modules/local-workspace/planning.js'
import { LocalWorkspaceService } from './modules/local-workspace/service.js'

test('planner presentation: independent status, reordering, columns, conflicts, isolation and backup', async () => {
  const base = mkdtempSync(join(tmpdir(), 'cathub-planning-'))
  try {
    const store = new FileWorkspace(base, 'owner'),
      service = new PlanningPresentationService(store)
    const roots = [
      { id: 'english', position: 0 },
      { id: 'networks', position: 1 },
      { id: 'linux', position: 2 }
    ]
    assert.deepEqual(await service.snapshot(), defaultPresentation())
    let state = await service.update(
      { revision: 0, action: 'move', id: 'networks', status: 'studying' },
      roots
    )
    state = await service.update(
      {
        revision: state.revision,
        action: 'move',
        id: 'linux',
        status: 'studying',
        beforeId: 'networks'
      },
      roots
    )
    assert.equal(state.cards.linux.order, 0)
    assert.equal(state.cards.networks.order, 1)
    await assert.rejects(
      service.update({ revision: 0, action: 'move', id: 'english', status: 'completed' }, roots),
      /outra aba/
    )
    await assert.rejects(
      service.update(
        { revision: state.revision, action: 'move', id: 'foreign', status: 'completed' },
        roots
      ),
      /conta/
    )
    await assert.rejects(
      service.update(
        { revision: state.revision, action: 'move', id: 'english', status: 'mastered' },
        roots
      ),
      /Status/
    )
    await assert.rejects(
      service.update(
        {
          revision: state.revision,
          action: 'move',
          id: 'english',
          status: 'paused',
          beforeId: 'networks'
        },
        roots
      ),
      /Destino/
    )
    const columns = [...state.columns]
      .reverse()
      .map((column) => ({
        ...column,
        title: column.id === 'planned' ? 'Meu backlog' : column.title
      }))
    state = await service.update({ revision: state.revision, action: 'columns', columns }, roots)
    assert.equal(
      (await new PlanningPresentationService(new FileWorkspace(base, 'owner')).snapshot())
        .columns[4].title,
      'Meu backlog'
    )
    await assert.rejects(
      service.update(
        {
          revision: state.revision,
          action: 'columns',
          columns: columns.map((column) => ({ ...column, visible: false }))
        },
        roots
      ),
      /visível/
    )
    assert.deepEqual(
      await new PlanningPresentationService(new FileWorkspace(base, 'other')).snapshot(),
      defaultPresentation()
    )
    assert.ok(
      (await new LocalWorkspaceService(store).backup()).files[
        'planning/presentation.json'
      ].includes('Meu backlog')
    )
    const concurrent = await Promise.allSettled([
      service.update(
        { revision: state.revision, action: 'move', id: 'english', status: 'completed' },
        roots
      ),
      new PlanningPresentationService(new FileWorkspace(base, 'owner')).update(
        { revision: state.revision, action: 'move', id: 'english', status: 'paused' },
        roots
      )
    ])
    assert.equal(concurrent.filter((result) => result.status === 'fulfilled').length, 1)
    store.writeText('planning/presentation.json', '{broken')
    await assert.rejects(service.snapshot(), /preservado/)
    assert.equal(store.text('planning/presentation.json'), '{broken')
  } finally {
    assert.ok(resolve(base).startsWith(resolve(tmpdir()) + sep + 'cathub-planning-'))
    rmSync(base, { recursive: true, force: true })
  }
})
