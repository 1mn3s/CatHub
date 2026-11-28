import type { Item } from './types'
import type { StudySession } from '../../../../server/src/modules/local-workspace/model'

export type PlanningIndex = {
  byId: Map<string, Item>
  children: Map<string, Item[]>
  subjectMinutes: Map<string, number>
}

export function createPlanningIndex(items: Item[], sessions: StudySession[]): PlanningIndex {
  const byId = new Map<string, Item>()
  const children = new Map<string, Item[]>()
  for (const item of items) {
    byId.set(item.id, item)
    if (item.parentId) {
      let list = children.get(item.parentId)
      if (!list) {
        list = []
        children.set(item.parentId, list)
      }
      list.push(item)
    }
  }
  const unique = new Map<string, StudySession>()
  for (const session of sessions) unique.set(session.id, session)
  const subjectMinutes = new Map<string, number>()
  for (const session of unique.values()) {
    if (session.subjectId)
      subjectMinutes.set(
        session.subjectId,
        (subjectMinutes.get(session.subjectId) || 0) + session.durationMs / 60000
      )
  }
  return { byId, children, subjectMinutes }
}

export function planningMetricsFromIndex(rootId: string, index: PlanningIndex) {
  const root = index.byId.get(rootId)
  const descendants: Item[] = [],
    visited = new Set<string>()
  const estimate = (item: Item): number => {
    if (visited.has(item.id)) return 0
    visited.add(item.id)
    descendants.push(item)
    const nested = (index.children.get(item.id) || []).reduce(
      (sum, child) => sum + estimate(child),
      0
    )
    return nested || item.estimatedMinutes
  }
  const plannedMinutes = root ? estimate(root) : 0
  let performedMinutes = 0
  let next: Item | undefined
  for (const item of descendants) {
    if (item.kind === 'subject') performedMinutes += index.subjectMinutes.get(item.id) || 0
    if (!next && item.kind === 'topic' && item.status !== 'mastered') next = item
  }
  return { plannedMinutes, performedMinutes, next, descendants }
}

export function planningMetrics(rootId: string, items: Item[], sessions: StudySession[]) {
  return planningMetricsFromIndex(rootId, createPlanningIndex(items, sessions))
}
