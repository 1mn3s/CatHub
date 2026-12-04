import { useId, useMemo, useRef, useState } from 'react'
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
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null)
  const [dragPosition, setDragPosition] = useState<{ id: string; x: number; y: number } | null>(null)
  const arrowId = useId().replace(/[^a-z0-9]/gi, '')
  const stageRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: string; dx: number; dy: number; x: number; y: number } | null>(null)
  const nodes = data.nodes.map(node => node.id === dragPosition?.id ? { ...node, x: dragPosition.x, y: dragPosition.y } : node)
  const selected = data.nodes.find(node => node.id === selectedId)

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
    if (connectFrom && connectFrom !== node.id) {
      const exists = data.edges.some((ed) => ed.from === connectFrom && ed.to === node.id)
      if (!exists) {
        commit({
          ...data,
          edges: [...data.edges, { id: makeId('e'), from: connectFrom, to: node.id }]
        })
      }
      setConnectFrom(null)
      e.preventDefault()
      return
    }
    if ((e.target as HTMLElement).tagName === 'TEXTAREA') return
    if (e.button !== 0) return
    e.preventDefault()
    setSelectedId(node.id)
    setSelectedEdge(null)
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return
    dragRef.current = {
      id: node.id,
      dx: e.clientX - rect.left - node.x,
      dy: e.clientY - rect.top - node.y,
      x: node.x, y: node.y
    }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const handleNodePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current || readOnly) return
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return
    const x = Math.max(4, Math.min(4000, Math.round(e.clientX - rect.left - dragRef.current.dx)))
    const y = Math.max(4, Math.min(3000, Math.round(e.clientY - rect.top - dragRef.current.dy)))
    const id = dragRef.current.id
    dragRef.current = { ...dragRef.current, x, y }
    setDragPosition({ id, x, y })
  }

  const handleNodePointerUp = () => {
    const drag = dragRef.current
    if (drag) commit({ ...data, nodes: data.nodes.map(node => node.id === drag.id ? { ...node, x: drag.x, y: drag.y } : node) })
    dragRef.current = null
    setDragPosition(null)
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
            <button type="button" className="studio-btn" onClick={() => addNode('title')}>+ Título</button>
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
            {selectedEdge && <button type="button" className="studio-btn danger" onClick={() => { commit({ ...data, edges: data.edges.filter(edge => edge.id !== selectedEdge) }); setSelectedEdge(null) }}>Remover conexão</button>}
          </div>
        )}
      </div>
      {selected && !readOnly && <div className="studio-toolbar studio-node-size">
        <label>Largura<input className="studio-input" type="number" min="100" max="600" aria-label="Largura do cartão" value={selected.w} onChange={e => { const w = Number(e.target.value); if (w >= 100 && w <= 600) commit({ ...data, nodes: data.nodes.map(n => n.id === selected.id ? { ...n, w } : n) }) }} /></label>
        <label>Altura<input className="studio-input" type="number" min="80" max="600" aria-label="Altura do cartão" value={selected.h} onChange={e => { const h = Number(e.target.value); if (h >= 80 && h <= 600) commit({ ...data, nodes: data.nodes.map(n => n.id === selected.id ? { ...n, h } : n) }) }} /></label>
      </div>}
      <p className="studio-help">Arraste pela alça do cartão. Para conectar, selecione a origem, clique em Conectar e depois no destino. Clique em uma linha para removê-la.</p>
      <div className="studio-canvas-scroll">
      <div
        ref={stageRef}
        className="studio-canvas-stage"
        style={{ width: Math.max(900, ...nodes.map(n => n.x + n.w + 100)), height: Math.max(500, ...nodes.map(n => n.y + n.h + 100)) }}
        onClick={(e) => {
          if (e.target === stageRef.current) {
            setSelectedId(null)
            setConnectFrom(null)
            setSelectedEdge(null)
          }
        }}
      >
        <svg
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
        >
          <defs>
            <marker
              id={arrowId}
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
            const from = nodes.find((n) => n.id === edge.from)
            const to = nodes.find((n) => n.id === edge.to)
            if (!from || !to) return null
            const dx = (to.x + to.w / 2) - (from.x + from.w / 2), dy = (to.y + to.h / 2) - (from.y + from.h / 2)
            const scaleFrom = 1 / Math.max(Math.abs(dx) / (from.w / 2), Math.abs(dy) / (from.h / 2), 1)
            const scaleTo = 1 / Math.max(Math.abs(dx) / (to.w / 2), Math.abs(dy) / (to.h / 2), 1)
            return (
              <line
                key={edge.id}
                x1={from.x + from.w / 2 + dx * scaleFrom}
                y1={from.y + from.h / 2 + dy * scaleFrom}
                x2={to.x + to.w / 2 - dx * scaleTo}
                y2={to.y + to.h / 2 - dy * scaleTo}
                stroke={edge.id === selectedEdge ? '#2563eb' : '#64748b'}
                strokeWidth="3"
                style={{ pointerEvents: readOnly ? 'none' : 'stroke', cursor: 'pointer' }}
                onClick={() => { setSelectedEdge(edge.id); setSelectedId(null) }}
                markerEnd={`url(#${arrowId})`}
              />
            )
          })}
        </svg>

        {nodes.map((node) => (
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
            onPointerCancel={() => { dragRef.current = null; setDragPosition(null) }}
          >
            <div className="studio-canvas-handle" role="button" tabIndex={readOnly ? -1 : 0} aria-label={`Mover cartão ${node.text.split('\n')[0]}`} onKeyDown={e => {
              if (readOnly || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
              e.preventDefault()
              commit({ ...data, nodes: data.nodes.map(n => n.id === node.id ? { ...n, x: Math.max(4, n.x + (e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0)), y: Math.max(4, n.y + (e.key === 'ArrowUp' ? -10 : e.key === 'ArrowDown' ? 10 : 0)) } : n) })
            }}>⠿ {node.kind === 'title' ? 'Título' : node.kind === 'sticky' ? 'Post-it' : 'Cartão'}</div>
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
    </div>
  )
}
