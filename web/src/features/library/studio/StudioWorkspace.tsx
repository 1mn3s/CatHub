import { lazy, Suspense, useEffect, useState } from 'react'
import {
  FileSpreadsheet,
  Frame,
  GitBranch,
  Kanban,
  LayoutDashboard,
  MapPin,
  Network,
  PenTool,
  RotateCcw,
  Save,
  Table
} from 'lucide-react'
import { HeaderNav } from '../../../components/AppSidebar'
import type { NoteDoc } from '../../../types'
import {
  defaultSourceForStudio,
  MERMAID_TEMPLATES,
  type StudioLanguage
} from './types'
import './studio.css'

const StudioBlockRenderer = lazy(() => import('./StudioBlockRenderer'))
const BlockPreview = lazy(() => import('../BlockPreview'))

type StudioToolId = StudioLanguage | 'mermaid'

type ToolMeta = {
  id: StudioToolId
  label: string
  description: string
  Icon: typeof Table
}

const TOOLS: ToolMeta[] = [
  { id: 'datatable', label: 'Tabela', description: 'Tabela estruturada com tipos, busca e ordenação', Icon: Table },
  { id: 'kanban', label: 'Quadro Kanban', description: 'Colunas e cartões arrastáveis por etapa', Icon: Kanban },
  { id: 'geomap', label: 'Geomapa', description: 'Mapa interativo offline com marcadores', Icon: MapPin },
  { id: 'dashboard', label: 'Apresentação Dashboard', description: 'KPIs, barras de progresso e modo apresentação', Icon: LayoutDashboard },
  { id: 'spreadsheet', label: 'Spreadsheet', description: 'Planilha com fórmulas (=SUM, =AVG, =MIN, =MAX)', Icon: FileSpreadsheet },
  { id: 'canvas', label: 'Tela', description: 'Quadro livre com cartões arrastáveis e conexões', Icon: Frame },
  { id: 'handwriting', label: 'Handwriting', description: 'Escrita à mão livre com caneta, marca-texto e borracha', Icon: PenTool },
  { id: 'mermaid', label: 'Diagramas Mermaid', description: 'Fluxogramas, sequência, estados, classes e mindmap', Icon: GitBranch },
  { id: 'mindmap', label: 'Mapa Mental', description: 'Árvore visual interativa de tópicos e subtópicos', Icon: Network }
]

const STORAGE_PREFIX = 'cathub.studio.draft.v1.'

function defaultSource(tool: StudioToolId): string {
  if (tool === 'mermaid') return MERMAID_TEMPLATES[0].code
  return defaultSourceForStudio(tool)
}

function loadDraft(tool: StudioToolId): string {
  try {
    const saved = localStorage.getItem(STORAGE_PREFIX + tool)
    if (saved && saved.trim()) return saved
  } catch {
    // ignore storage errors
  }
  return defaultSource(tool)
}

export function StudioWorkspace({
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onFlashcards,
  onGraph,
  onSaveAsNote
}: {
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onChat: () => void
  onFlashcards: () => void
  onGraph: () => void
  onSaveAsNote: (title: string, doc: NoteDoc) => Promise<void>
}) {
  const [activeTool, setActiveTool] = useState<StudioToolId>('datatable')
  const [source, setSource] = useState<string>(() => loadDraft('datatable'))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setSource(loadDraft(activeTool))
  }, [activeTool])

  const updateSource = (next: string) => {
    setSource(next)
    try {
      localStorage.setItem(STORAGE_PREFIX + activeTool, next)
    } catch {
      // ignore storage quota errors
    }
  }

  const currentMeta = TOOLS.find((t) => t.id === activeTool) || TOOLS[0]

  const handleSaveAsNote = async () => {
    if (saving) return
    setSaving(true)
    try {
      const doc: NoteDoc = {
        type: 'doc',
        attrs: { documentView: activeTool },
        content: [
          {
            type: 'codeBlock',
            attrs: { language: activeTool },
            content: source ? [{ type: 'text', text: source }] : []
          }
        ]
      }
      await onSaveAsNote(currentMeta.label, doc)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="studio-workspace" style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: 'var(--bg, #f8fafc)', color: 'var(--text, #0f172a)' }}>
      <header
        className="top-bar"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '8px 16px',
          borderBottom: '1px solid var(--border, #e2e8f0)',
          background: 'var(--surface, #ffffff)',
          flexShrink: 0
        }}
      >
        <HeaderNav
          active="studio"
          onLibrary={onLibrary}
          onCurriculum={onCurriculum}
          onDashboard={onDashboard}
          onChat={onChat}
          onFlashcards={onFlashcards}
          onGraph={onGraph}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn secondary sm"
            onClick={() => updateSource(defaultSource(activeTool))}
            title="Restaurar modelo inicial desta ferramenta"
          >
            <RotateCcw size={15} /> Restaurar exemplo
          </button>
          <button
            type="button"
            className="btn primary sm"
            disabled={saving}
            onClick={() => void handleSaveAsNote()}
          >
            <Save size={15} /> {saving ? 'Salvando…' : 'Salvar na biblioteca'}
          </button>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Ferramentas do Estúdio Visual"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 6,
          padding: '10px 16px',
          borderBottom: '1px solid var(--border, #e2e8f0)',
          background: 'var(--surface-2, #f8fafc)',
          flexShrink: 0
        }}
      >
        {TOOLS.map(({ id, label, Icon }) => {
          const active = id === activeTool
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`studio-btn ${active ? 'primary' : ''}`}
              style={{ padding: '6px 11px', fontSize: '0.82rem' }}
              onClick={() => setActiveTool(id)}
            >
              <Icon size={15} aria-hidden="true" />
              <span>{label}</span>
            </button>
          )
        })}
      </div>

      <main style={{ flex: 1, overflow: 'auto', padding: 16, maxWidth: 1280, width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>
        <div style={{ marginBottom: 10 }}>
          <h1 style={{ margin: 0, fontSize: '1.15rem' }}>{currentMeta.label}</h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.83rem', opacity: 0.75 }}>
            {currentMeta.description} · Você também pode escolher este formato no cabeçalho de qualquer nota.
          </p>
        </div>

        <div
          style={{
            border: '1px solid var(--border, #e2e8f0)',
            borderRadius: 12,
            overflow: 'hidden',
            background: 'var(--surface, #ffffff)'
          }}
        >
          {activeTool === 'mermaid' ? (
            <div className="studio-block" style={{ borderTop: 'none' }}>
              <div className="studio-header">
                <strong style={{ fontSize: '0.92rem' }}>Editor de Diagramas Mermaid</strong>
                <div className="studio-toolbar">
                  {MERMAID_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className="studio-btn"
                      onClick={() => updateSource(tpl.code)}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                  gap: 12
                }}
              >
                <textarea
                  aria-label="Código Mermaid"
                  value={source}
                  onChange={(e) => updateSource(e.target.value)}
                  style={{
                    minHeight: 280,
                    fontFamily: 'monospace',
                    fontSize: '0.84rem',
                    padding: 10,
                    borderRadius: 8,
                    border: '1px solid var(--border, #cbd5e1)',
                    background: 'var(--surface-2, #f8fafc)',
                    color: 'inherit',
                    resize: 'vertical'
                  }}
                />
                <div
                  style={{
                    minHeight: 280,
                    padding: 12,
                    borderRadius: 8,
                    border: '1px solid var(--border, #e2e8f0)',
                    background: '#ffffff',
                    overflow: 'auto'
                  }}
                >
                  <Suspense fallback={<p role="status">Renderizando diagrama…</p>}>
                    <BlockPreview language="mermaid" source={source} />
                  </Suspense>
                </div>
              </div>
            </div>
          ) : (
            <Suspense fallback={<p role="status" style={{ padding: 16 }}>Carregando ferramenta…</p>}>
              <StudioBlockRenderer
                language={activeTool}
                source={source}
                onChange={updateSource}
              />
            </Suspense>
          )}
        </div>
      </main>
    </div>
  )
}
