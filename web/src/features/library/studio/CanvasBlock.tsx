import { useMemo, useRef, useState } from 'react'
import {
  defaultCanvas,
  makeId,
  safeParseJson,
  type CanvasData,
  type CanvasNodeItem
} from './types'

const NODE_COLORS = ['#dbeafe', '#fef3c7', '#dcfce7', '#fce7f3', '#ede9fe']

export function CanvasBlock({
  source,
  onChange,
  readOnly = false
}: {
  source: string
  onChange?: (next: string) => void
  readOnly?: boolean
}) {
  const data = useMemo<CanvasData>(() => {
    const parsed = safeParseJson<Partial<CanvasData>>(source, {})
    const fallback = defaultCanvas()
    return {
      title: typeof parsed.title === 'string' ? parsed.title : fallback.title,
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : fallback.nodes,
      edges: Array.isArray(parsed.edges) ? parsed.edges : fallback.edges
    }
  }, [source])

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [connectFrom, setConnectFrom] = useState<string | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null)

  const commit = (next: CanvasData) => {
    if (readOnly) return
    onChange?.(JSON.stringify(next, null, 2))
  }

  const addNode = (kind: CanvasNodeItem['kind']) => {
    const idx = data.nodes.length
    const node: CanvasNodeItem = {
      id: makeId('n'),
      x: 24 + (idx % 4) * 48,
      y: 24 + Math.floor(idx / 4) * 48,
      w: kind === 'title' ? 180 : 160,
      h: kind === 'title' ? 52 : 84,
      text: kind === 'title' ? 'Título do bloco' : 'Nova nota na tela',
      color: NODE_COLORS[idx % NODE_COLORS.length],
      kind
    }
    commit({ ...data, nodes: [...data.nodes, node] })
    setSelectedId(node.id)
  }

  const deleteSelected = () => {
    if (!selectedId) return
    commit({
      ...data,
      nodes: data.nodes.filter((n) => n.id !== selectedId),
      edges: data.edges.filter((e) => e.from !== selectedId && e.to !== selectedId)
    })
    setSelectedId(null)
    setConnectFrom(null)
  }

  const handleNodePointerDown = (e: React.PointerEvent, node: CanvasNodeItem) => {
    if (readOnly) return
    if ((e.target as HTMLElement).tagName === 'TEXTAREA') return
    if (connectFrom && connectFrom !== node.id) {
      const exists = data.edges.some((ed) => ed.from === connectFrom && ed.to === node.id)
      if (!exists) {
        commit({
          ...data,
          edges: [...data.edges, { id: makeId('e'), from: connectFrom, to: node.id }]
        })
      }
      setConnectFrom(null)
      return
    }
    setSelectedId(node.id)
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return
    dragRef.current = {
      id: node.id,
      dx: e.clientX - rect.left - node.x,
      dy: e.clientY - rect.top - node.y
    }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const handleNodePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current || readOnly) return
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return
    const x = Math.max(4, Math.min(rect.width - 60, Math.round(e.clientX - rect.left - dragRef.current.dx)))
    const y = Math.max(4, Math.min(rect.height - 40, Math.round(e.clientY - rect.top - dragRef.current.dy)))
    const id = dragRef.current.id
    commit({
      ...data,
      nodes: data.nodes.map((n) => (n.id === id ? { ...n, x, y } : n))
    })
  }

  const handleNodePointerUp = () => {
    dragRef.current = null
  }

  return (
    <div className="studio-block" contentEditable={false} aria-label="Tela interativa">
      <div className="studio-header">
        <input
          className="studio-title-input"
          value={data.title}
          readOnly={readOnly}
          aria-label="Título da tela"
          onChange={(e) => commit({ ...data, title: e.target.value })}
        />
        {!readOnly && (
          <div className="studio-toolbar">
            <button type="button" className="studio-btn primary" onClick={() => addNode('card')}>
              + Cartão
            </button>
            <button type="button" className="studio-btn" onClick={() => addNode('sticky')}>
              + Post-it
            </button>
            <button
              type="button"
              className={`studio-btn ${connectFrom ? 'active' : ''}`}
              disabled={!selectedId}
              onClick={() => setConnectFrom((prev) => (prev ? null : selectedId))}
            >
              {connectFrom ? 'Clique no destino…' : 'Conectar'}
            </button>
            {selectedId && (
              <>
                {NODE_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Cor ${color}`}
                    onClick={() =>
                      commit({
                        ...data,
                        nodes: data.nodes.map((n) => (n.id === selectedId ? { ...n, color } : n))
                      })
                    }
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: '50%',
                      border: '1px solid #94a3b8',
                      background: color,
                      cursor: 'pointer'
                    }}
                  />
                ))}
                <button type="button" className="studio-btn danger" onClick={deleteSelected}>
                  Remover
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div
        ref={stageRef}
        className="studio-canvas-stage"
        onClick={(e) => {
          if (e.target === stageRef.current) {
            setSelectedId(null)
            setConnectFrom(null)
          }
        }}
      >
        <svg
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
        >
          <defs>
            <marker
              id="canvas-arrow"
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
            >
              <path d="M0,0 L8,4 L0,8 Z" fill="#64748b" />
            </marker>
          </defs>
          {data.edges.map((edge) => {
            const from = data.nodes.find((n) => n.id === edge.from)
            const to = data.nodes.find((n) => n.id === edge.to)
            if (!from || !to) return null
            return (
              <line
                key={edge.id}
                x1={from.x + from.w / 2}
                y1={from.y + from.h / 2}
                x2={to.x + to.w / 2}
                y2={to.y + to.h / 2}
                stroke="#64748b"
                strokeWidth="2"
                markerEnd="url(#canvas-arrow)"
              />
            )
          })}
        </svg>

        {data.nodes.map((node) => (
          <div
            key={node.id}
            className={`studio-canvas-node ${node.id === selectedId ? 'selected' : ''}`}
            style={{
              left: node.x,
              top: node.y,
              width: node.w,
              height: node.h,
              background: node.color
            }}
            onPointerDown={(e) => handleNodePointerDown(e, node)}
            onPointerMove={handleNodePointerMove}
            onPointerUp={handleNodePointerUp}
          >
            <textarea
              value={node.text}
              readOnly={readOnly}
              aria-label="Conteúdo do bloco na tela"
              onFocus={() => setSelectedId(node.id)}
              onChange={(e) =>
                commit({
                  ...data,
                  nodes: data.nodes.map((n) => (n.id === node.id ? { ...n, text: e.target.value } : n))
                })
              }
            />
          </div>
        ))}
      </div>
    </div>
  )
}
