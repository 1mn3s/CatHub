import { ResponsiveActions } from '../../components/ActionMenu'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Menu, Moon, Network, RotateCcw, Search, Settings2, Sun, ZoomIn, ZoomOut } from 'lucide-react'
import { api } from '../../api'
import { registerActiveWorker } from '../../diagnostics/clientLogger'
import { AppSidebar, HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { LearningIndicator } from '../learning/LearningContext'
import type { GraphEdge, GraphNode, GraphPayload, SimNode } from './forceLayout'
import './graph.css'

export function KnowledgeGraphWorkspace({
  theme,
  onTheme,
  onSettings,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onFlashcards,
  onOpenNote,
  onOpenFolder,
  onOpenLesson
}: {
  theme: 'dark' | 'light'
  onTheme: () => void
  onSettings?: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onChat: () => void
  onFlashcards?: () => void
  onOpenNote: (id: string) => void
  onOpenFolder?: (id: string) => void
  onOpenLesson: (id: string) => void
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [data, setData] = useState<GraphPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [layoutBusy, setLayoutBusy] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [showHierarchy, setShowHierarchy] = useState(true)
  const [showOrphans, setShowOrphans] = useState(true)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({})
  const draggingNode = useRef<{ id: string; moved: number } | null>(null)
  const suppressClick = useRef(false)
  const panning = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null)
  const layoutWorkerRef = useRef<Worker | null>(null)
  const layoutJobIdRef = useRef(0)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 180)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    const dispose = () => {
      if (layoutWorkerRef.current) {
        layoutWorkerRef.current.onmessage = layoutWorkerRef.current.onerror = null
        layoutWorkerRef.current.terminate()
        layoutWorkerRef.current = null
      }
    }
    const unregister = registerActiveWorker('graph-layout', dispose)
    return () => {
      unregister()
      dispose()
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api<GraphPayload>('/graph')
      setData(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar grafo')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    if (!data) return { nodes: [] as GraphNode[], edges: [] as GraphEdge[] }
    const edges = data.edges.filter((e) => showHierarchy || e.kind !== 'hierarchy')
    const connected = new Set<string>()
    for (const e of edges) {
      connected.add(e.source)
      connected.add(e.target)
    }
    const q = debouncedSearch.trim().toLocaleLowerCase('pt-BR')
    const nodes = data.nodes.filter((n) => {
      if (!showOrphans && !connected.has(n.id)) return false
      if (q && !n.title.toLocaleLowerCase('pt-BR').includes(q)) return false
      return true
    })
    const nodeIds = new Set(nodes.map((n) => n.id))
    return {
      nodes,
      edges: edges.filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target))
    }
  }, [data, showHierarchy, showOrphans, debouncedSearch])

  useEffect(() => {
    if (!filtered.nodes.length) {
      layoutJobIdRef.current += 1
      setPositions({})
      setLayoutBusy(false)
      return
    }
    setLayoutBusy(true)
    const jobId = ++layoutJobIdRef.current
    // Reuse a single layout worker across filter changes to avoid repeated module Worker churn.
    let worker = layoutWorkerRef.current
    if (!worker) {
      worker = new Worker(new URL('./layout.worker.ts', import.meta.url), { type: 'module' })
      layoutWorkerRef.current = worker
    }
    worker.onmessage = ({ data: payload }: MessageEvent<SimNode[] | { jobId: number; nodes: SimNode[] }>) => {
      if (Array.isArray(payload)) {
        if (jobId !== layoutJobIdRef.current) return
        const map: Record<string, { x: number; y: number }> = {}
        for (const node of payload) map[node.id] = { x: node.x, y: node.y }
        setPositions(map)
        setLayoutBusy(false)
        return
      }
      if (payload.jobId !== layoutJobIdRef.current) return
      const map: Record<string, { x: number; y: number }> = {}
      for (const node of payload.nodes) map[node.id] = { x: node.x, y: node.y }
      setPositions(map)
      setLayoutBusy(false)
    }
    worker.onerror = () => {
      if (layoutWorkerRef.current === worker) {
        worker.terminate()
        layoutWorkerRef.current = null
      }
      if (jobId !== layoutJobIdRef.current) return
      setError('Não foi possível organizar o grafo. Tente recarregar.')
      setLayoutBusy(false)
    }
    worker.postMessage({ ...filtered, jobId })
  }, [filtered])

  const orphanCount = useMemo(() => (data?.nodes || []).filter((n) => n.orphan).length, [data])

  const activateNode = (n: GraphNode) => {
    if (suppressClick.current) {
      suppressClick.current = false
      return
    }
    if (n.kind === 'lesson') onOpenLesson(n.entityId)
    else if (n.kind === 'folder' && onOpenFolder) onOpenFolder(n.entityId)
    else onOpenNote(n.entityId)
  }

  return (
    <div className="app-shell">
      <AppSidebar
        active="graph"
        open={sidebarOpen}
        onOpen={() => setSidebarOpen(true)}
        onClose={() => setSidebarOpen(false)}
        onLibrary={onLibrary}
        onCurriculum={onCurriculum}
        onDashboard={onDashboard}
        onChat={onChat}
        onFlashcards={onFlashcards}
        onGraph={() => setSidebarOpen(false)}
      >
        <div className="sidebar-section-title">
          <span>GRAFO DE CONHECIMENTO</span>
        </div>
        <div className="tree-list" style={{ padding: '0 10px' }}>
          <p className="empty-mini">
            {data
              ? `${data.nodes.length} nós · ${data.edges.length} conexões · ${orphanCount} órfãos`
              : 'Carregando…'}
          </p>
        </div>
      </AppSidebar>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn mobile-only"
              aria-label="Abrir menu"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={22} />
            </button>
            <HeaderNav
              active="graph"
              onLibrary={onLibrary}
              onCurriculum={onCurriculum}
              onDashboard={onDashboard}
              onChat={onChat}
              onFlashcards={onFlashcards}
              onGraph={() => {}}
            />
            <span className="breadcrumb">
              <Network size={15} /> <strong>Grafo de Conhecimento</strong>
            </span>
          </div>
          <ResponsiveActions>
            <LearningIndicator allowQuickStart />
            <SidebarTools />
            <button
              type="button"
              className="icon-btn header-icon-btn"
              title="Trocar tema"
              aria-label="Trocar tema"
              onClick={onTheme}
            >
              {theme === 'dark' ? <Sun size={21} /> : <Moon size={21} />}
            </button>
            {onSettings && (
              <button
                type="button"
                className="icon-btn header-icon-btn"
                title="Configurações"
                aria-label="Configurações"
                onClick={onSettings}
              >
                <Settings2 size={21} />
              </button>
            )}
          </ResponsiveActions>
        </header>
        <main id="main-content" tabIndex={-1} className="graph-main">
          <div className="graph-toolbar">
            <label className="study-ux-search">
              <Search size={15} />
              <input
                aria-label="Filtrar nós do grafo"
                placeholder="Filtrar notas e aulas…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label className="graph-toggle">
              <input
                type="checkbox"
                checked={showHierarchy}
                onChange={(e) => setShowHierarchy(e.target.checked)}
              />
              Hierarquia de pastas
            </label>
            <label className="graph-toggle">
              <input
                type="checkbox"
                checked={showOrphans}
                onChange={(e) => setShowOrphans(e.target.checked)}
              />
              Mostrar órfãos ({orphanCount})
            </label>
            <div className="graph-zoom-controls" aria-label="Controles de zoom do grafo">
              <button
                type="button"
                className="icon-btn sm"
                title="Diminuir zoom"
                aria-label="Diminuir zoom"
                disabled={zoom <= 0.42}
                onClick={() => setZoom((z) => Math.max(0.4, Math.round((z - 0.2) * 100) / 100))}
              >
                <ZoomOut size={15} />
              </button>
              <span className="graph-zoom-pct">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                className="icon-btn sm"
                title="Aumentar zoom"
                aria-label="Aumentar zoom"
                disabled={zoom >= 2.58}
                onClick={() => setZoom((z) => Math.min(2.6, Math.round((z + 0.2) * 100) / 100))}
              >
                <ZoomIn size={15} />
              </button>
              <button
                type="button"
                className="btn secondary sm"
                onClick={() => {
                  setPan({ x: 0, y: 0 })
                  setZoom(1)
                }}
              >
                <RotateCcw size={14} /> Centralizar
              </button>
            </div>
          </div>
          {error && (
            <p role="alert" className="error-banner">
              {error}
            </p>
          )}
          <div className="graph-canvas-wrap" aria-busy={layoutBusy}>
            {layoutBusy && <p role="status" className="graph-layout-status">Organizando conexões…</p>}
            {loading ? (
              <p role="status" style={{ padding: 20 }}>
                Montando grafo…
              </p>
            ) : filtered.nodes.length === 0 ? (
              <div className="graph-empty-state" role="status">
                <Network size={28} />
                <p>
                  {search.trim()
                    ? `Nenhum nó corresponde a “${search.trim()}”.`
                    : 'Nenhum item visível.'}
                </p>
                {(search.trim() || !showOrphans) && (
                  <button
                    type="button"
                    className="btn secondary sm"
                    onClick={() => {
                      setSearch('')
                      setShowOrphans(true)
                    }}
                  >
                    Limpar filtros
                  </button>
                )}
              </div>
            ) : (
              <svg
                className={`graph-svg ${panning.current ? 'is-panning' : ''}`}
                viewBox="0 0 960 620"
                onWheel={(e) => {
                  e.preventDefault()
                  setZoom((z) => Math.max(0.4, Math.min(2.6, z * (e.deltaY < 0 ? 1.1 : 0.91))))
                }}
                onPointerDown={(e) => {
                  if ((e.target as Element).closest('.graph-node')) return
                  panning.current = { x: e.clientX, y: e.clientY, origX: pan.x, origY: pan.y }
                }}
                onPointerMove={(e) => {
                  if (draggingNode.current) {
                    const drag = draggingNode.current
                    drag.moved += Math.hypot(e.movementX, e.movementY)
                    setPositions((prev) => {
                      const cur = prev[drag.id]
                      if (!cur) return prev
                      return {
                        ...prev,
                        [drag.id]: { x: cur.x + e.movementX / zoom, y: cur.y + e.movementY / zoom }
                      }
                    })
                    return
                  }
                  if (panning.current) {
                    setPan({
                      x: panning.current.origX + (e.clientX - panning.current.x),
                      y: panning.current.origY + (e.clientY - panning.current.y)
                    })
                  }
                }}
                onPointerUp={() => {
                  if (draggingNode.current && draggingNode.current.moved > 5) {
                    suppressClick.current = true
                  }
                  draggingNode.current = null
                  panning.current = null
                }}
                onPointerLeave={() => {
                  draggingNode.current = null
                  panning.current = null
                }}
              >
                <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                  {filtered.edges.map((e, i) => {
                    const s = positions[e.source]
                    const t = positions[e.target]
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
                  {filtered.nodes.map((n) => {
                    const pos = positions[n.id]
                    if (!pos) return null
                    const r = Math.min(13, 5.5 + Math.sqrt(n.degree) * 2.2)
                    return (
                      <g
                        key={n.id}
                        className={`graph-node kind-${n.kind} ${n.orphan ? 'is-orphan' : ''}`}
                        onPointerDown={(ev) => {
                          ev.stopPropagation()
                          suppressClick.current = false
                          draggingNode.current = { id: n.id, moved: 0 }
                        }}
                        onClick={() => activateNode(n)}
                      >
                        <circle cx={pos.x} cy={pos.y} r={r}>
                          <title>{`${n.title} (${n.degree} conexões)`}</title>
                        </circle>
                        <text x={pos.x + r + 5} y={pos.y + 4}>
                          {n.title.slice(0, 28)}
                        </text>
                      </g>
                    )
                  })}
                </g>
              </svg>
            )}
            <div className="graph-legend" aria-label="Legenda do grafo">
              <span>
                <i className="graph-dot" style={{ background: 'var(--accent)' }} /> Nota
              </span>
              <span>
                <i className="graph-dot" style={{ background: '#f59e0b' }} /> Pasta
              </span>
              <span>
                <i className="graph-dot" style={{ background: '#a855f7' }} /> Aula vinculada
              </span>
              <span>
                <i className="graph-dot" style={{ background: 'var(--muted)' }} /> Órfã
              </span>
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}
