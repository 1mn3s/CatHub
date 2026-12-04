import { useMemo, useRef, useState } from 'react'
import { makeId, type MindmapData, type MindmapNode } from './types'
import { flattenTree, layoutMindmap, moveMindmapNode, removeNode, updateTree, wrapLabel } from './mindmapModel'

const COLORS = ['#2563eb', '#16a34a', '#d97706', '#7c3aed', '#dc2626', '#0891b2']

export function MindmapBlock({ source, onChange, readOnly = false }: { source: string; onChange?: (next: string) => void; readOnly?: boolean }) {
  const data = useMemo(() => JSON.parse(source) as MindmapData, [source])
  const [selectedId, setSelectedId] = useState(data.root.id)
  const [zoom, setZoom] = useState(1)
  const stage = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const tree = useMemo(() => flattenTree(data.root), [data.root])
  const selected = tree.find(item => item.node.id === selectedId) || tree[0]
  const selectedNode = selected.node
  const descendants = new Set(flattenTree(selectedNode).map(item => item.node.id))
  const { items, width, height } = useMemo(() => layoutMindmap(data.root), [data.root])
  const commit = (root: MindmapNode) => { if (!readOnly) onChange?.(JSON.stringify({ ...data, root }, null, 2)) }
  const add = (sibling = false) => {
    const parent = sibling ? selected.parent : selectedNode
    if (!parent) return
    const id = makeId('mm'), color = parent.id === data.root.id ? COLORS[parent.children.length % COLORS.length] : parent.color
    commit(updateTree(data.root, parent.id, node => ({ ...node, collapsed: false, children: [...node.children, { id, label: 'Novo tópico', color, children: [] }] })))
    setSelectedId(id)
    window.requestAnimationFrame(() => { input.current?.focus(); input.current?.select() })
  }
  const reorder = (direction: -1 | 1) => {
    const parent = selected.parent
    if (!parent) return
    const index = parent.children.findIndex(node => node.id === selectedNode.id), target = index + direction
    if (target < 0 || target >= parent.children.length) return
    commit(updateTree(data.root, parent.id, node => {
      const children = [...node.children]
      ;[children[index], children[target]] = [children[target], children[index]]
      return { ...node, children }
    }))
  }
  return <div className="studio-block" contentEditable={false} aria-label="Mapa mental">
    <div className="studio-header">
      <input className="studio-title-input" value={data.title} readOnly={readOnly} aria-label="Título do mapa mental" onChange={e => onChange?.(JSON.stringify({ ...data, title: e.target.value }, null, 2))} />
      <div className="studio-toolbar">
        <button type="button" className="studio-btn" aria-label="Diminuir mapa" disabled={zoom <= .3} onClick={() => setZoom(v => Math.max(.3, v - .15))}>−</button><span>{Math.round(zoom * 100)}%</span><button type="button" className="studio-btn" aria-label="Aumentar mapa" disabled={zoom >= 2} onClick={() => setZoom(v => Math.min(2, v + .15))}>+</button>
        <button type="button" className="studio-btn" onClick={() => setZoom(Math.min(1, Math.max(.3, ((stage.current?.clientWidth || width) - 24) / width)))}>Ajustar mapa</button>
      </div>
    </div>
    {!readOnly && <div className="studio-mindmap-inspector">
      <label>Tópico selecionado<input ref={input} className="studio-input" aria-label="Texto do nó selecionado" value={selectedNode.label} onChange={e => commit(updateTree(data.root, selectedNode.id, node => ({ ...node, label: e.target.value })))} /></label>
      <label>Cor<input type="color" aria-label="Cor do tópico" value={selectedNode.color} onChange={e => commit(updateTree(data.root, selectedNode.id, node => ({ ...node, color: e.target.value })))} /></label>
      <div className="studio-toolbar">
        <button type="button" className="studio-btn primary" onClick={() => add()}>+ Subtópico</button><button type="button" className="studio-btn" disabled={!selected.parent} onClick={() => add(true)}>+ Tópico irmão</button>
        <button type="button" className="studio-btn" disabled={!selectedNode.children.length} onClick={() => commit(updateTree(data.root, selectedNode.id, node => ({ ...node, collapsed: !node.collapsed })))}>{selectedNode.collapsed ? 'Expandir' : 'Recolher'}</button>
        <button type="button" className="studio-btn" disabled={!selected.parent || selected.parent.children[0].id === selectedNode.id} onClick={() => reorder(-1)}>Subir tópico</button>
        <button type="button" className="studio-btn" disabled={!selected.parent || selected.parent.children.at(-1)?.id === selectedNode.id} onClick={() => reorder(1)}>Descer tópico</button>
        <button type="button" className="studio-btn danger" disabled={!selected.parent} onClick={() => { commit(removeNode(data.root, selectedNode.id)); setSelectedId(selected.parent?.id || data.root.id) }}>Remover nó</button>
      </div>
      {selected.parent && <label>Mover para<select className="studio-select" aria-label="Tópico pai" value={selected.parent.id} onChange={e => commit(moveMindmapNode(data.root, selectedNode.id, e.target.value))}>{tree.filter(item => !descendants.has(item.node.id)).map(item => <option key={item.node.id} value={item.node.id}>{'— '.repeat(item.depth)}{item.node.label}</option>)}</select></label>}
    </div>}
    <p className="studio-help">{tree.length} tópicos · Selecione um tópico para editar. Enter abre o texto.</p>
    <div ref={stage} className="studio-mindmap-stage">
      <svg className="studio-mindmap-svg" width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Tópicos do mapa mental">
        {items.map(item => item.parentX === undefined ? null : <path key={`edge-${item.node.id}`} d={`M ${item.parentX + 96} ${item.parentY} C ${item.x - 120} ${item.parentY}, ${item.x - 120} ${item.y}, ${item.x - 96} ${item.y}`} fill="none" stroke={item.node.color} strokeWidth="2" />)}
        {items.map(item => {
          const root = item.node.id === data.root.id, lines = wrapLabel(item.node.label), active = item.node.id === selectedNode.id
          return <g key={item.node.id} transform={`translate(${item.x},${item.y})`} role="button" tabIndex={0} aria-label={item.node.label} aria-pressed={active} onClick={() => setSelectedId(item.node.id)} onDoubleClick={() => { setSelectedId(item.node.id); input.current?.focus() }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(item.node.id); input.current?.focus() } }} style={{ cursor: 'pointer' }}>
            <title>{item.node.label}</title><rect x="-96" y="-36" width="192" height="72" rx={root ? 22 : 10} fill={root ? item.node.color : '#ffffff'} stroke={item.node.color} strokeWidth={active ? 4 : 1.5} />
            <text textAnchor="middle" fontSize="12" fontWeight={root ? 700 : 500} fill={root ? '#ffffff' : '#0f172a'}>{lines.map((line, index) => <tspan key={index} x="0" y={(index - (lines.length - 1) / 2) * 17 + 4}>{line}</tspan>)}</text>
            {item.node.collapsed && item.node.children.length > 0 && <g><circle cx="99" r="11" fill={item.node.color} /><text x="99" y="4" textAnchor="middle" fill="white" fontSize="11">{item.node.children.length}</text></g>}
          </g>
        })}
      </svg>
    </div>
  </div>
}
