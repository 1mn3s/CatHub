export type GraphNode = {
  id: string
  entityId: string
  title: string
  kind: 'folder' | 'note' | 'lesson'
  parentId: string | null
  pinned: boolean
  degree: number
  orphan: boolean
}

export type GraphEdge = {
  source: string
  target: string
  kind: 'wikilink' | 'hierarchy' | 'lesson'
}

export type GraphPayload = {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

export type SimNode = GraphNode & { x: number; y: number; vx: number; vy: number }

export function computeForceLayout(
  nodes: GraphNode[],
  edges: GraphEdge[],
  width: number,
  height: number,
  focusId?: string
): SimNode[] {
  const cx = width / 2
  const cy = height / 2
  const radius = Math.min(width, height) * 0.34
  const sim: SimNode[] = nodes.map((n, i) => {
    if (focusId && n.id === focusId) return { ...n, x: cx, y: cy, vx: 0, vy: 0 }
    const angle = (i / Math.max(1, nodes.length)) * Math.PI * 2
    const r = radius * (0.55 + ((i * 37) % 10) * 0.05)
    return { ...n, x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, vx: 0, vy: 0 }
  })
  const byId = new Map(sim.map((n) => [n.id, n]))
  const iterations = Math.min(120, Math.max(45, 180 - Math.floor(nodes.length / 2)))
  const repulsion = nodes.length > 80 ? 1400 : 2400
  const linkDist = nodes.length > 80 ? 70 : 95

  for (let step = 0; step < iterations; step++) {
    for (let i = 0; i < sim.length; i++) {
      const a = sim[i]
      for (let j = i + 1; j < sim.length; j++) {
        const b = sim[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const distSq = dx * dx + dy * dy + 25
        const force = repulsion / distSq
        const dist = Math.sqrt(distSq)
        const fx = (dx / dist) * force
        const fy = (dy / dist) * force
        a.vx -= fx
        a.vy -= fy
        b.vx += fx
        b.vy += fy
      }
    }
    for (const edge of edges) {
      const a = byId.get(edge.source)
      const b = byId.get(edge.target)
      if (!a || !b) continue
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dist = Math.sqrt(dx * dx + dy * dy) || 1
      const pull = (dist - linkDist) * 0.045
      const fx = (dx / dist) * pull
      const fy = (dy / dist) * pull
      a.vx += fx
      a.vy += fy
      b.vx -= fx
      b.vy -= fy
    }
    for (const n of sim) {
      if (focusId && n.id === focusId) {
        n.x = cx
        n.y = cy
        n.vx = 0
        n.vy = 0
        continue
      }
      n.vx = (n.vx + (cx - n.x) * 0.008) * 0.82
      n.vy = (n.vy + (cy - n.y) * 0.008) * 0.82
      n.x = Math.max(28, Math.min(width - 28, n.x + n.vx))
      n.y = Math.max(28, Math.min(height - 28, n.y + n.vy))
    }
  }
  return sim
}
