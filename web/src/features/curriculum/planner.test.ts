import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planningMetrics } from './planner'
import type { Item } from './types'
import type { StudySession } from '../../../../server/src/modules/local-workspace/model'

test('planning metrics: estimates use specific descendants, sessions count once, mastery remains separate', () => {
  const item = (
    id: string,
    parentId: string | null,
    kind: Item['kind'],
    estimatedMinutes: number
  ): Item => ({
    id,
    parentId,
    kind,
    estimatedMinutes,
    title: id,
    description: '',
    position: 0,
    priority: 'normal',
    difficulty: 'beginner',
    tags: [],
    status: kind === 'topic' ? 'diagnose' : null,
    topicType: kind === 'topic' ? 'activity' : null,
    progress: { total: 1, mastered: 0, percent: 0 },
    createdAt: '',
    updatedAt: ''
  })
  const items = [
    item('plan', null, 'area', 600),
    item('subject', 'plan', 'subject', 200),
    item('course', 'subject', 'course', 100),
    item('a', 'course', 'topic', 30),
    item('b', 'course', 'topic', 60),
    item('foreign', null, 'area', 80)
  ]
  const session = {
    id: 'session',
    revision: 1,
    subjectId: 'subject',
    durationMs: 60000
  } as StudySession
  const result = planningMetrics('plan', items, [
    session,
    session,
    { ...session, id: 'other', subjectId: 'foreign' }
  ])
  assert.equal(result.plannedMinutes, 90)
  assert.equal(result.performedMinutes, 1)
  assert.equal(result.next?.id, 'a')
  assert.equal(items[3].status, 'diagnose')
  assert.equal(planningMetrics('foreign', items, []).plannedMinutes, 80)
})
