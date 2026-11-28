import { lazy, Suspense } from 'react'
import {
  Cloud,
  Download,
  FileText,
  History,
  Link2,
  List,
  Network,
  Pin,
  PinOff,
  Plus,
  Printer,
  Trash2,
  X
} from 'lucide-react'
import { download } from '../../api'
import type { Page, PageMeta } from '../../types'
import { DetailsPanel } from '../../components/DetailsPanel'
import { LoadingState } from '../../components/LoadingState'
import type { DocMetrics } from './docMetrics'

const LocalKnowledgeGraph = lazy(() =>
  import('../graph/LocalKnowledgeGraph').then((m) => ({ default: m.LocalKnowledgeGraph }))
)

export type BacklinksData = {
  notes: Array<{ id: string; title: string }>
  lessons: Array<{ id: string; title: string }>
}

export function NoteDetailsContent({
  open,
  current,
  pages,
  docMetrics,
  backlinks,
  onClose,
  onCloseMobile,
  onScrollToHeading,
  onOpenPage,
  onOpenFolder,
  onOpenCurriculum,
  onUpdatePage,
  onAddSubpage,
  onOpenRevisions,
  onFlush,
  onRemovePage,
  onMessage
}: {
  open: boolean
  current: Page
  pages: PageMeta[]
  docMetrics: DocMetrics
  backlinks: BacklinksData | null
  onClose: () => void
  onCloseMobile: () => void
  onScrollToHeading: (index: number) => void
  onOpenPage: (id: string) => void
  onOpenFolder: (id: string) => void
  onOpenCurriculum: (id: string) => void
  onUpdatePage: (patch: { parentId?: string | null; pinned?: boolean }) => void
  onAddSubpage: (parentId: string) => void
  onOpenRevisions: () => void
  onFlush: (id: string) => Promise<boolean>
  onRemovePage: () => void
  onMessage: (text: string) => void
}) {
  return (
    <DetailsPanel open={open} onClose={onCloseMobile}>
      <div className="right-title">
        <span>DETALHES DA PÁGINA</span>
        <button className="icon-btn" title="Fechar detalhes" onClick={onClose}>
          <X size={17} />
        </button>
      </div>
      {docMetrics.headings.length > 0 && (
        <div className="right-section">
          <label>
            <List size={13} /> SUMÁRIO ({docMetrics.headings.length})
          </label>
          <nav className="outline-list" aria-label="Sumário da página">
            {docMetrics.headings.map((h) => (
              <button
                key={`${h.index}-${h.text}`}
                type="button"
                className={`outline-item level-${h.level} lvl-${h.level}`}
                onClick={() => onScrollToHeading(h.index)}
              >
                {h.text}
              </button>
            ))}
          </nav>
        </div>
      )}
      <div className="right-section">
        <label>
          <Link2 size={13} /> REFERÊNCIAS (BACKLINKS)
        </label>
        {backlinks && (backlinks.notes.length > 0 || backlinks.lessons.length > 0) ? (
          <div className="backlinks-list">
            {backlinks.notes.map((ref) => (
              <button
                key={ref.id}
                type="button"
                className="option-line"
                onClick={() => onOpenPage(ref.id)}
              >
                <FileText size={15} /> {ref.title}
              </button>
            ))}
            {backlinks.lessons.map((ref) => (
              <button
                key={ref.id}
                type="button"
                className="option-line"
                onClick={() => onOpenCurriculum(ref.id)}
              >
                <Link2 size={15} /> Aula: {ref.title}
              </button>
            ))}
          </div>
        ) : (
          <p className="empty-mini">Nenhuma nota ou aula aponta para esta página.</p>
        )}
      </div>
      <div className="right-section">
        <label htmlFor="note-parent">LOCALIZAÇÃO</label>
        <select
          id="note-parent"
          value={current.parentId || ''}
          onChange={(e) => onUpdatePage({ parentId: e.target.value || null })}
        >
          <option value="">Raiz da biblioteca</option>
          {pages
            .filter((p) => p.id !== current.id)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
        </select>
      </div>
      <div className="right-section">
        <label>DESTAQUE</label>
        <button className="option-line" onClick={() => onUpdatePage({ pinned: !current.pinned })}>
          {current.pinned ? <PinOff size={17} /> : <Pin size={17} />}{' '}
          {current.pinned ? 'Remover dos fixados' : 'Fixar na biblioteca'}
        </button>
      </div>
      <div className="right-section">
        <label>HIERARQUIA</label>
        <button className="option-line" onClick={() => onAddSubpage(current.id)}>
          <Plus size={17} /> Criar subpágina
        </button>
      </div>
      <div className="right-section">
        <label>
          <Network size={13} /> GRAFO LOCAL
        </label>
        <Suspense fallback={<LoadingState label="Carregando grafo…" />}>
          <LocalKnowledgeGraph
            pageId={current.id}
            onOpenNote={onOpenPage}
            onOpenFolder={onOpenFolder}
            onOpenLesson={onOpenCurriculum}
          />
        </Suspense>
      </div>
      <div className="right-section">
        <label>EXPORTAR & VERSÕES</label>
        <button type="button" className="option-line" onClick={onOpenRevisions}>
          <History size={17} /> Histórico de versões
        </button>
        <button type="button" className="option-line" onClick={() => window.print()}>
          <Printer size={17} /> Imprimir / Salvar PDF
        </button>
        <button
          className="option-line"
          onClick={() =>
            void (async () => {
              if (!(await onFlush(current.id))) return
              await download(
                `/pages/${current.id}/markdown`,
                `${current.title.replace(/\W+/g, '-')}.md`
              ).catch((e) => onMessage(e.message))
            })()
          }
        >
          <Download size={17} /> Baixar Markdown
        </button>
      </div>
      <div className="right-section delete-area">
        <button className="option-line danger" onClick={onRemovePage}>
          <Trash2 size={17} /> Excluir página
        </button>
      </div>
      <div className="right-bottom">
        <Cloud size={16} /> Armazenada no seu servidor
      </div>
    </DetailsPanel>
  )
}
