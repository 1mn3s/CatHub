import type { Item } from './types'
import type { StudySession } from '../../../../server/src/modules/local-workspace/model'

export function planningMetrics(rootId: string, items: Item[], sessions: StudySession[]) {
  const children = new Map<string, Item[]>()
  for (const item of items)
    if (item.parentId) children.set(item.parentId, [...(children.get(item.parentId) || []), item])
  const root = items.find((item) => item.id === rootId)
  const descendants: Item[] = [],
    visited = new Set<string>()
  const estimate = (item: Item): number => {
    if (visited.has(item.id)) return 0
    visited.add(item.id)
    descendants.push(item)
    const nested = (children.get(item.id) || []).reduce((sum, child) => sum + estimate(child), 0)
    return nested || item.estimatedMinutes
  }
  const plannedMinutes = root ? estimate(root) : 0
  const subjects = new Set(
    descendants.filter((item) => item.kind === 'subject').map((item) => item.id)
  )
  const unique = new Map(sessions.map((session) => [session.id, session]))
  const performedMinutes =
    [...unique.values()]
      .filter((session) => session.subjectId && subjects.has(session.subjectId))
      .reduce((sum, session) => sum + session.durationMs, 0) / 60000
  return {
    plannedMinutes,
    performedMinutes,
    next: descendants.find((item) => item.kind === 'topic' && item.status !== 'mastered'),
    descendants
  }
}
