import { useMemo, useState } from 'react'
import { defaultMindmap, makeId, safeParseJson, type MindmapData, type MindmapNode } from './types'

const BRANCH_COLORS = ['#2563eb', '#16a34a', '#d97706', '#7c3aed', '#dc2626', '#0891b2']

type PositionedNode = {
  node: MindmapNode
  x: number
  y: number
  parentX?: number
  parentY?: number
}

function updateTree(
  node: MindmapNode,
  targetId: string,
  fn: (n: MindmapNode) => MindmapNode
): MindmapNode {
  if (node.id === targetId) return fn(node)
  return { ...node, children: node.children.map((c) => updateTree(c, targetId, fn)) }
}

function removeNode(node: MindmapNode, targetId: string): MindmapNode {
  return {
    ...node,
    children: node.children
      .filter((c) => c.id !== targetId)
      .map((c) => removeNode(c, targetId))
  }
}

function findNode(node: MindmapNode, id: string): MindmapNode | null {
  if (node.id === id) return node
  for (const child of node.children) {
    const found = findNode(child, id)
    if (found) return found
  }
  return null
}

function layoutTree(root: MindmapNode): { items: PositionedNode[]; width: number; height: number } {
  const items: PositionedNode[] = []
  let leafRow = 0
  const rowStep = 50
  const colStep = 175

  const walk = (node: MindmapNode, depth: number): { y: number } => {
    const x = 90 + depth * colStep
    const visibleChildren = node.collapsed ? [] : node.children
    if (!visibleChildren.length) {
      const y = 38 + leafRow * rowStep
      leafRow++
      items.push({ node, x, y })
      return { y }
    }
    const childYs = visibleChildren.map((child) => walk(child, depth + 1).y)
    const y = (childYs[0] + childYs[childYs.length - 1]) / 2
    items.push({ node, x, y })
    for (const child of visibleChildren) {
      const found = items.find((i) => i.node.id === child.id)
      if (found) {
        found.parentX = x
        found.parentY = y
      }
    }
    return { y }
  }

  walk(root, 0)
  const maxX = items.reduce((m, i) => Math.max(m, i.x), 300) + 130
  const maxY = Math.max(240, leafRow * rowStep + 40)
  return { items, width: maxX, height: maxY }
}

export function MindmapBlock({
  source,
  onChange,
  readOnly = false
}: {
  source: string
  onChange?: (next: string) => void
  readOnly?: boolean
}) {
  const data = useMemo<MindmapData>(() => {
    const parsed = safeParseJson<Partial<MindmapData>>(source, {})
    const fallback = defaultMindmap()
    return {
      title: typeof parsed.title === 'string' ? parsed.title : fallback.title,
      root: parsed.root && typeof parsed.root === 'object' ? parsed.root : fallback.root
    }
  }, [source])

  const [selectedId, setSelectedId] = useState<string>(data.root.id)
  const selectedNode = useMemo(() => findNode(data.root, selectedId) || data.root, [data.root, selectedId])
  const { items, width, height } = useMemo(() => layoutTree(data.root), [data.root])

  const commit = (next: MindmapData) => {
    if (readOnly) return
    onChange?.(JSON.stringify(next, null, 2))
  }

  const addChild = () => {
    const newId = makeId('mm')
    const color =
      selectedNode.id === data.root.id
        ? BRANCH_COLORS[(selectedNode.children.length + 1) % BRANCH_COLORS.length]
        : selectedNode.color
    commit({
      ...data,
      root: updateTree(data.root, selectedNode.id, (n) => ({
        ...n,
        collapsed: false,
        children: [...n.children, { id: newId, label: 'Novo tópico', color, children: [] }]
      }))
    })
    setSelectedId(newId)
  }

  const deleteSelected = () => {
    if (selectedNode.id === data.root.id) return
    commit({ ...data, root: removeNode(data.root, selectedNode.id) })
    setSelectedId(data.root.id)
  }

  return (
    <div className="studio-block" contentEditable={false} aria-label="Mapa mental">
      <div className="studio-header">
        <input
          className="studio-title-input"
          value={data.title}
          readOnly={readOnly}
          aria-label="Título do mapa mental"
          onChange={(e) => commit({ ...data, title: e.target.value })}
        />
        {!readOnly && (
          <div className="studio-toolbar">
            <input
              className="studio-input"
              style={{ width: 150 }}
              aria-label="Texto do nó selecionado"
              value={selectedNode.label}
              onChange={(e) =>
                commit({
                  ...data,
                  root: updateTree(data.root, selectedNode.id, (n) => ({
                    ...n,
                    label: e.target.value
                  }))
                })
              }
            />
            <button type="button" className="studio-btn primary" onClick={addChild}>
              + Subtópico
            </button>
            {selectedNode.children.length > 0 && (
              <button
                type="button"
                className="studio-btn"
                onClick={() =>
                  commit({
                    ...data,
                    root: updateTree(data.root, selectedNode.id, (n) => ({
                      ...n,
                      collapsed: !n.collapsed
                    }))
                  })
                }
              >
                {selectedNode.collapsed ? 'Expandir' : 'Recolher'}
              </button>
            )}
            {selectedNode.id !== data.root.id && (
              <button type="button" className="studio-btn danger" onClick={deleteSelected}>
                Remover nó
              </button>
            )}
          </div>
        )}
      </div>

      <div className="studio-mindmap-stage">
        <svg className="studio-mindmap-svg" width={width} height={height} role="img" aria-label="Mapa mental">
          {items.map((item) => {
            if (item.parentX === undefined || item.parentY === undefined) return null
            const mx = (item.parentX + item.x) / 2
            return (
              <path
                key={`edge-${item.node.id}`}
                d={`M ${item.parentX + 56} ${item.parentY} C ${mx} ${item.parentY}, ${mx} ${item.y}, ${item.x - 56} ${item.y}`}
                fill="none"
                stroke={item.node.color}
                strokeWidth="2.2"
                strokeOpacity="0.7"
              />
            )
          })}
          {items.map((item) => {
            const isSel = item.node.id === selectedNode.id
            const isRoot = item.node.id === data.root.id
            const boxW = Math.max(108, Math.min(156, item.node.label.length * 7.4 + 26))
            return (
              <g
                key={item.node.id}
                transform={`translate(${item.x}, ${item.y})`}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedId(item.node.id)}
              >
                <rect
                  x={-boxW / 2}
                  y={-17}
                  width={boxW}
                  height={34}
                  rx={isRoot ? 17 : 9}
                  fill={isRoot ? item.node.color : '#ffffff'}
                  stroke={item.node.color}
                  strokeWidth={isSel ? 3 : 1.8}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="12"
                  fontWeight={isRoot ? '700' : '500'}
                  fill={isRoot ? '#ffffff' : '#0f172a'}
                >
                  {item.node.label.length > 20 ? `${item.node.label.slice(0, 19)}…` : item.node.label}
                </text>
                {item.node.collapsed && item.node.children.length > 0 && (
                  <circle cx={boxW / 2 + 6} cy={0} r={7} fill={item.node.color} />
                )}
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}
