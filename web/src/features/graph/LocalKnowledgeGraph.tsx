import { useEffect, useMemo, useState } from 'react'
import { api } from '../../api'
import './graph.css'

import { computeForceLayout } from './forceLayout'
import type { GraphPayload } from './forceLayout'
export { computeForceLayout } from './forceLayout'
export type { GraphNode, GraphEdge, GraphPayload, SimNode } from './forceLayout'

export function LocalKnowledgeGraph({
  pageId,
  onOpenNote,
  onOpenFolder,
  onOpenLesson
}: {
  pageId: string
  onOpenNote: (id: string) => void
  onOpenFolder?: (id: string) => void
  onOpenLesson: (id: string) => void
}) {
  const [data, setData] = useState<GraphPayload | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void api<GraphPayload>('/graph', { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setData(res)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [pageId])

  const local = useMemo(() => {
    if (!data) return null
    const neighbors = new Set<string>([pageId])
    const localEdges = data.edges.filter((e) => {
      if (e.source === pageId || e.target === pageId) {
        neighbors.add(e.source)
        neighbors.add(e.target)
        return true
      }
      return false
    })
    const localNodes = data.nodes.filter((n) => neighbors.has(n.id))
    const laidOut = computeForceLayout(localNodes, localEdges, 260, 200, pageId)
    return { nodes: laidOut, edges: localEdges }
  }, [data, pageId])

  if (!local || local.nodes.length <= 1) {
    return <p className="empty-mini">Sem conexões diretas.</p>
  }

  const byId = new Map(local.nodes.map((n) => [n.id, n]))
  return (
    <div className="graph-local-box">
      <svg className="graph-svg" viewBox="0 0 260 200" aria-label="Grafo local da nota">
        {local.edges.map((e, i) => {
          const s = byId.get(e.source)
          const t = byId.get(e.target)
          if (!s || !t) return null
          return (
            <line
              key={i}
              x1={s.x}
              y1={s.y}
              x2={t.x}
              y2={t.y}
              className={`graph-edge kind-${e.kind}`}
            />
          )
        })}
        {local.nodes.map((n) => (
          <g
            key={n.id}
            className={`graph-node kind-${n.kind} ${n.id === pageId ? 'is-focus' : ''}`}
            onClick={() => {
              if (n.kind === 'lesson') onOpenLesson(n.entityId)
              else if (n.kind === 'folder' && onOpenFolder) onOpenFolder(n.entityId)
              else onOpenNote(n.entityId)
            }}
          >
            <circle cx={n.x} cy={n.y} r={n.id === pageId ? 8 : 6}>
              <title>{n.title}</title>
            </circle>
            <text x={n.x + 10} y={n.y + 4}>
              {n.title.slice(0, 18)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}
