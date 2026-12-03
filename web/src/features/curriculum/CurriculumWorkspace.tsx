import { ResponsiveActions } from '../../components/ActionMenu'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Copy,
  Download,
  Menu,
  Move,
  Plus,
  Search,
  Settings2,
  Sun,
  Moon,
  Trash2,
  X
} from 'lucide-react'
import { api, download } from '../../api'
import type { PageMeta } from '../../types'
import type { PlanView } from '../../navigation/router'
import { AppSidebar, HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { LearningIndicator } from '../learning/LearningContext'
import { iconForCurriculum } from '../../components/icons'
import { CurriculumTree } from './CurriculumTree'
import { CurriculumEditor } from './CurriculumEditor'
import { ItemDialog } from './ItemDialog'
import { WorkspaceTabs } from '../../components/WorkspaceTabs'
import type { Item, Detail, Kind, Filters } from './types'
import {
  labels,
  statuses,
  priorities,
  difficulties,
  kinds,
  emptyFilters,
  nextKind,
  sortItems
} from './types'
import './curriculum.css'
import { StudyPlanner } from './StudyPlanner'
const Importer = lazy(() =>
  import('../curriculum-import/Importer').then((module) => ({ default: module.Importer }))
)
const Learning = lazy(() =>
  import('../assessment/Learning').then((module) => ({ default: module.Learning }))
)
const Exercises = lazy(() =>
  import('../exercises/Exercises').then((module) => ({ default: module.Exercises }))
)

type Props = {
  initialItemId?: string
  initialView?: PlanView
  onViewChange?: (view: PlanView) => void
  username: string
  theme: 'dark' | 'light'
  onTheme: () => void
  onSettings?: () => void
  onExit: () => void
  onDashboard: () => void
  onChat?: () => void
  onFlashcards?: () => void
  onGraph?: () => void
  onOpenNote: (id: string) => void
  studiesSubbar?: ReactNode
}
function Progress({ item }: { item: Item }) {
  return (
    <div className="curr-progress">
      <div>
        <span>
          {item.progress.mastered}/{item.progress.total} tópicos dominados
        </span>
        <strong>{item.progress.percent}%</strong>
      </div>
      <progress max={100} value={item.progress.percent} aria-label={`Progresso de ${item.title}`} />
    </div>
  )
}
export function CurriculumWorkspace({
  initialItemId,
  initialView = 'overview',
  onViewChange,
  username: _username,
  theme,
  onTheme,
  onSettings,
  onExit,
  onDashboard,
  onChat,
  onFlashcards,
  onGraph,
  onOpenNote,
  studiesSubbar
}: Props) {
  const [section, setSection] = useState<PlanView>(initialView)
  useEffect(() => setSection(initialView), [initialView])
  const changeSection = (view: PlanView) => {
    setSection(view)
    onViewChange?.(view)
  }
  const [items, setItems] = useState<Item[]>([]),
    [pages, setPages] = useState<PageMeta[]>([]),
    [selected, setSelected] = useState<Detail | null>(null)
  const [filters, setFilters] = useState<Filters>(emptyFilters),
    [visible, setVisible] = useState<Set<string>>(new Set()),
    [matches, setMatches] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(new Set()),
    [sidebar, setSidebar] = useState(false),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [filterLoading, setFilterLoading] = useState(false),
    [error, setError] = useState('')
  const [dialog, setDialog] = useState<{ kind: Kind; parentId: string | null; item?: Item } | null>(
    null
  )
  const [detailSection, setDetailSection] = useState('overview')
  const [detailVisited, setDetailVisited] = useState(new Set(['overview']))
  const changeDetailSection = async (value: string) => {
    if (!(await guard.current())) return
    setDetailSection(value)
    setDetailVisited((previous) => new Set([...previous, value]))
    document.querySelector('.curr-main')?.scrollTo({ top: 0 })
  }
  const guard = useRef<() => Promise<boolean>>(async () => true)
  const selectedId = useRef<string | null>(null),
    navigation = useRef(0)
  const notify = useCallback((message: string) => setError(message), [])
  const reload = useCallback(async () => {
    const result = await api<{ items: Item[] }>('/curriculum/items')
    setItems(result.items)
  }, [])
  useEffect(() => {
    let active = true
    Promise.all([api<{ items: Item[] }>('/curriculum/items'), api<{ pages: PageMeta[] }>('/pages')])
      .then(([curriculum, notes]) => {
        if (active) {
          setItems(curriculum.items)
          setPages(notes.pages)
          setExpanded(new Set<string>())
        }
      })
      .catch((error) => {
        if (active) notify(error.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [notify])
  const filtering = Object.values(filters).some(Boolean)
  useEffect(() => {
    if (!filtering) {
      setVisible(new Set(items.map((item) => item.id)))
      setMatches(new Set(items.map((item) => item.id)))
      setFilterLoading(false)
      return
    }
    const controller = new AbortController()
    setFilterLoading(true)
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value))
      void api<{ items: Item[]; matchedIds: string[] }>(`/curriculum/items?${query}`, {
        signal: controller.signal
      })
        .then((result) => {
          if (!controller.signal.aborted) {
            setVisible(new Set(result.items.map((item) => item.id)))
            setMatches(new Set(result.matchedIds))
          }
        })
        .catch((error) => {
          if (!controller.signal.aborted) notify(error.message)
        })
        .finally(() => {
          if (!controller.signal.aborted) setFilterLoading(false)
        })
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [filters, filtering, items, notify])
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const crumbs: Item[] = []
  let ancestor: Item | undefined = selected ? byId.get(selected.id) : undefined
  while (ancestor) {
    crumbs.unshift(ancestor)
    ancestor = ancestor.parentId ? byId.get(ancestor.parentId) : undefined
  }
  const siblings = items.filter((item) => item.parentId === selected?.parentId).sort(sortItems)
  const children = items.filter((item) => item.parentId === (selected?.id || null)).sort(sortItems)
  async function open(id: string | null) {
    const request = ++navigation.current
    if (!(await guard.current()) || request !== navigation.current) {
      if (request === navigation.current) setBusy(false)
      return
    }
    if (!id) changeSection('overview')
    setBusy(true)
    try {
      const detail = id ? (await api<{ item: Detail }>(`/curriculum/items/${id}`)).item : null
      if (request === navigation.current) {
        selectedId.current = id
        setSelected(detail)
        setDetailSection('overview')
        setDetailVisited(new Set(['overview']))
        setSidebar(false)
        const ancestors: string[] = []
        let node = detail ? byId.get(detail.id) : undefined
        while (node) {
          ancestors.push(node.id)
          node = node.parentId ? byId.get(node.parentId) : undefined
        }
        setExpanded((previous) => new Set([...previous, ...ancestors]))
      }
    } catch (error) {
      if (request === navigation.current)
        notify(error instanceof Error ? error.message : 'Falha ao abrir conteúdo')
    } finally {
      if (request === navigation.current) setBusy(false)
    }
  }
  useEffect(() => {
    if (!loading && initialItemId) void open(initialItemId)
  }, [loading, initialItemId])
  const onSaved = useCallback(
    async (item: Detail) => {
      await reload()
      setError('')
      if (selectedId.current === item.id) setSelected(item)
    },
    [reload]
  )
  async function action(work: () => Promise<void>) {
    if (busy || !(await guard.current())) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível concluir')
    } finally {
      setBusy(false)
    }
  }
  async function refreshSelected(id: string) {
    await reload()
    const result = await api<{ item: Detail }>(`/curriculum/items/${id}`)
    selectedId.current = id
    setSelected(result.item)
    setDetailSection('overview')
    setDetailVisited(new Set(['overview']))
  }
  async function showCreate(kind: Kind, parentId: string | null, item?: Item) {
    if (!(await guard.current())) return
    setDialog({ kind, parentId, item })
  }
  async function dialogSubmit(values: {
    title?: string
    parentId: string | null
    position?: number
  }) {
    if (!dialog) return
    const result = dialog.item
      ? await api<{ item: Detail }>(`/curriculum/items/${dialog.item.id}/move`, {
          method: 'POST',
          body: JSON.stringify({ parentId: values.parentId, position: values.position })
        })
      : await api<{ item: Detail }>('/curriculum/items', {
          method: 'POST',
          body: JSON.stringify({ ...values, kind: dialog.kind })
        })
    setDialog(null)
    await refreshSelected(result.item.id)
    setExpanded((previous) => new Set([...previous, ...(values.parentId ? [values.parentId] : [])]))
  }
  async function duplicate() {
    if (!selected) return
    const result = await api<{ item: Detail }>(`/curriculum/items/${selected.id}/duplicate`, {
      method: 'POST',
      body: '{}'
    })
    await refreshSelected(result.item.id)
  }
  async function remove() {
    if (!selected) return
    if (
      !window.confirm(
        `Excluir “${selected.title}” e todos os seus descendentes? Notas da biblioteca e imagens serão preservadas.`
      )
    )
      return
    const parentId = selected.parentId
    await api(`/curriculum/items/${selected.id}?subtree=true`, { method: 'DELETE' })
    selectedId.current = null
    setSelected(null)
    setDetailSection('overview')
    setDetailVisited(new Set(['overview']))
    await reload()
    if (parentId) {
      const result = await api<{ item: Detail }>(`/curriculum/items/${parentId}`)
      selectedId.current = parentId
      setSelected(result.item)
    }
  }
  async function reorder(direction: number) {
    if (!selected) return
    await api(`/curriculum/items/${selected.id}/move`, {
      method: 'POST',
      body: JSON.stringify({ parentId: selected.parentId, position: selected.position + direction })
    })
    await refreshSelected(selected.id)
  }
  async function linkNote(pageId: string, remove: boolean) {
    if (!selected) return
    const result = await api<{ item: Detail }>(
      `/curriculum/items/${selected.id}/notes${remove ? `/${pageId}` : ''}`,
      {
        method: remove ? 'DELETE' : 'POST',
        ...(remove ? {} : { body: JSON.stringify({ pageId }) })
      }
    )
    setSelected(result.item)
  }
  async function exit(noteId?: string) {
    if (!(await guard.current())) return
    if (noteId) onOpenNote(noteId)
    else onExit()
  }
  const card = (item: Item) => {
    const Icon = iconForCurriculum(item.kind, item.title)
    return (
      <button
        type="button"
        key={item.id}
        className="curr-card"
        disabled={busy}
        onClick={() => void open(item.id)}
      >
        <span className="curr-kicker curr-kicker-icon">
          <Icon size={18} aria-hidden="true" />
          {labels[item.kind]}
        </span>
        <h3>{item.title}</h3>
        {item.description && <p>{item.description}</p>}
        {['subject', 'course', 'area', 'module', 'lesson'].includes(item.kind) ? (
          <Progress item={item} />
        ) : (
          <span className={`curr-status-badge ${item.status}`}>
            {statuses[item.status || 'diagnose']}
          </span>
        )}
        <span className="curr-card-meta">
          {priorities[item.priority]} · {difficulties[item.difficulty]}
          {item.estimatedMinutes ? ` · ${Number((item.estimatedMinutes / 60).toFixed(2))} h` : ''}
        </span>
      </button>
    )
  }
  return (
    <div className="app-shell curr-shell">
      <AppSidebar
        onOpen={() => setSidebar(true)}
        active="curriculum"
        open={sidebar}
        onClose={() => setSidebar(false)}
        onLibrary={() => void exit()}
        onCurriculum={() => void open(null)}
        onDashboard={() =>
          void (async () => {
            if (await guard.current()) onDashboard()
          })()
        }
        onChat={
          onChat
            ? () =>
                void (async () => {
                  if (await guard.current()) onChat()
                })()
            : undefined
        }
        onFlashcards={
          onFlashcards
            ? () =>
                void (async () => {
                  if (await guard.current()) onFlashcards()
                })()
            : undefined
        }
        onGraph={
          onGraph
            ? () =>
                void (async () => {
                  if (await guard.current()) onGraph()
                })()
            : undefined
        }
      >
        <div className="curr-search">
          <Search size={16} />
          <input
            data-global-search
            aria-label="Buscar no currículo"
            placeholder="Buscar título ou conteúdo…"
            value={filters.search}
            onChange={(event) =>
              setFilters((previous) => ({ ...previous, search: event.target.value }))
            }
          />
        </div>
        <details className="curr-filters">
          <summary>Filtros {filtering ? 'ativos' : ''}</summary>
          <div className="curr-filter-grid curr-form">
            <label>
              Nível
              <select
                value={filters.kind}
                onChange={(event) =>
                  setFilters((previous) => ({ ...previous, kind: event.target.value }))
                }
              >
                <option value="">Todos</option>
                {kinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {labels[kind]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Status do tópico
              <select
                value={filters.status}
                onChange={(event) =>
                  setFilters((previous) => ({ ...previous, status: event.target.value }))
                }
              >
                <option value="">Todos</option>
                {Object.entries(statuses).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Prioridade
              <select
                value={filters.priority}
                onChange={(event) =>
                  setFilters((previous) => ({ ...previous, priority: event.target.value }))
                }
              >
                <option value="">Todas</option>
                {Object.entries(priorities).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Dificuldade
              <select
                value={filters.difficulty}
                onChange={(event) =>
                  setFilters((previous) => ({ ...previous, difficulty: event.target.value }))
                }
              >
                <option value="">Todas</option>
                {Object.entries(difficulties).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {filtering && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => setFilters(emptyFilters)}
            >
              Limpar filtros
            </button>
          )}
        </details>
        <div className="curr-tree-caption">
          <span>PLANEJAMENTO</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Criar área de conhecimento"
            onClick={() => void showCreate('area', null)}
            disabled={busy}
          >
            <Plus size={17} />
          </button>
        </div>
        <div className="curr-tree-scroll">
          {loading ? (
            <p className="empty-mini">Carregando currículo…</p>
          ) : (
            <CurriculumTree
              items={items}
              visible={visible}
              matches={matches}
              selected={selected?.id || null}
              expanded={expanded}
              filtering={filtering}
              onSelect={(id) => void open(id)}
              onToggle={(id) =>
                setExpanded((previous) => {
                  const result = new Set(previous)
                  result.has(id) ? result.delete(id) : result.add(id)
                  return result
                })
              }
            />
          )}
        </div>
        <div className="sidebar-results" role="status">
          {filterLoading
            ? 'Filtrando…'
            : filtering
              ? `${matches.size} resultados`
              : `${items.length} conteúdos`}
        </div>
      </AppSidebar>
      <div className="workspace">
        <header className="topbar curr-topbar">
          <button
            type="button"
            className="icon-btn curr-mobile"
            aria-label="Abrir menu"
            aria-controls="app-sidebar"
            aria-expanded={sidebar}
            onClick={() => setSidebar(true)}
          >
            <Menu size={22} />
          </button>
          <HeaderNav
            active="curriculum"
            onLibrary={() => void exit()}
            onCurriculum={() => void open(null)}
            onDashboard={() =>
              void (async () => {
                if (await guard.current()) onDashboard()
              })()
            }
            onChat={
              onChat
                ? () =>
                    void (async () => {
                      if (await guard.current()) onChat()
                    })()
                : undefined
            }
            onFlashcards={
              onFlashcards
                ? () =>
                    void (async () => {
                      if (await guard.current()) onFlashcards()
                    })()
                : undefined
            }
            onGraph={
              onGraph
                ? () =>
                    void (async () => {
                      if (await guard.current()) onGraph()
                    })()
                : undefined
            }
          />
          <nav className="curr-breadcrumbs" aria-label="Caminho do conteúdo">
            {crumbs.length > 0 && (
              <button type="button" onClick={() => void open(null)}>
                Planejamento de estudos
              </button>
            )}
            {crumbs.map((item, index) => (
              <span key={item.id}>
                <ChevronRight size={13} />
                <button
                  type="button"
                  aria-current={index === crumbs.length - 1 ? 'page' : undefined}
                  onClick={() => void open(item.id)}
                >
                  {item.title}
                </button>
              </span>
            ))}
          </nav>
          <ResponsiveActions className="curr-top-actions">
            <LearningIndicator allowQuickStart />
            <SidebarTools />
            <button
              type="button"
              className="icon-btn header-icon-btn"
              aria-label="Exportar backup completo"
              title="Exportar backup completo"
              onClick={() =>
                void action(async () => {
                  await download(
                    '/backup',
                    `lm-study-backup-${new Date().toISOString().slice(0, 10)}.json`
                  )
                })
              }
            >
              <Download size={21} />
            </button>
            <button
              type="button"
              className="icon-btn header-icon-btn"
              aria-label="Trocar tema"
              title="Trocar tema"
              onClick={onTheme}
            >
              {theme === 'dark' ? <Sun size={21} /> : <Moon size={21} />}
            </button>
            {onSettings && (
              <button
                type="button"
                className="icon-btn header-icon-btn"
                aria-label="Configurações"
                title="Configurações"
                onClick={onSettings}
              >
                <Settings2 size={21} />
              </button>
            )}
          </ResponsiveActions>
        </header>
        {studiesSubbar}
        <main id="main-content" tabIndex={-1} className="curr-main" aria-busy={busy || loading}>
          {!selected ? (
            <div className="curr-content">
              <nav className="curr-sections" aria-label="Seções do planejamento">
                {(
                  [
                    ['overview', 'Planejamentos'],
                    ['learning', 'Avaliações e revisões'],
                    ['exercises', 'Exercícios'],
                    ['import', 'Importar e exportar']
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-current={section === id ? 'page' : undefined}
                    onClick={() => changeSection(id)}
                  >
                    {label}
                  </button>
                ))}
              </nav>
              {section === 'overview' ? (
                <StudyPlanner
                  items={items}
                  visible={visible}
                  loading={loading || filterLoading}
                  busy={busy}
                  search={filters.search}
                  onSearch={(search) => setFilters((previous) => ({ ...previous, search }))}
                  onOpen={(id) => void open(id)}
                  onCreate={() => void showCreate('area', null)}
                  onReload={reload}
                />
              ) : (
                <Suspense fallback={<p role="status">Carregando ferramentas…</p>}>
                  {section === 'learning' && <Learning items={items} onChange={reload} />}
                  {section === 'exercises' && <Exercises contextId={null} items={items} />}
                  {section === 'import' && <Importer items={items} onImported={reload} />}
                </Suspense>
              )}
            </div>
          ) : (
            <div className="curr-content">
              <div className="curr-toolbar">
                <div className="curr-actions">
                  {nextKind(selected.kind) && (
                    <button
                      type="button"
                      className="btn primary"
                      disabled={busy}
                      onClick={() => void showCreate(nextKind(selected.kind)!, selected.id)}
                    >
                      <Plus size={16} /> {labels[nextKind(selected.kind)!]}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={busy}
                    onClick={() => void action(duplicate)}
                  >
                    <Copy size={16} /> Duplicar
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={busy}
                    onClick={() => void showCreate(selected.kind, selected.parentId, selected)}
                  >
                    <Move size={16} /> Mover
                  </button>
                </div>
                <div className="curr-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy || selected.position === 0}
                    aria-label="Mover para cima"
                    onClick={() => void action(() => reorder(-1))}
                  >
                    <ArrowUp size={18} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy || selected.position >= siblings.length - 1}
                    aria-label="Mover para baixo"
                    onClick={() => void action(() => reorder(1))}
                  >
                    <ArrowDown size={18} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn curr-danger"
                    disabled={busy}
                    aria-label="Excluir conteúdo"
                    onClick={() => void action(remove)}
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>
              <div className="curr-detail-summary">
                <span>{labels[selected.kind]}</span>
                {selected.kind !== 'topic' && <Progress item={byId.get(selected.id) || selected} />}
              </div>
              <WorkspaceTabs
                id="planning-detail"
                label="Seções deste conteúdo"
                value={detailSection}
                onChange={(value) => void changeDetailSection(value)}
                tabs={[
                  {
                    id: 'overview',
                    label: selected.kind === 'lesson' ? 'Aula e anotações' : 'Visão geral'
                  },
                  ...(selected.kind !== 'topic'
                    ? [{ id: 'contents', label: `Conteúdos (${children.length})` }]
                    : []),
                  ...(['subject', 'course', 'lesson'].includes(selected.kind)
                    ? [{ id: 'exercises', label: 'Exercícios deste conteúdo' }]
                    : [])
                ]}
              />
              <div
                role="tabpanel"
                id="planning-detail-overview-panel"
                aria-labelledby="planning-detail-overview-tab"
                hidden={detailSection !== 'overview'}
              >
                <CurriculumEditor
                  key={selected.id}
                  item={selected}
                  pages={pages}
                  guard={guard}
                  onSaved={onSaved}
                  onError={notify}
                  onLink={linkNote}
                  onOpenNote={(id) => void exit(id)}
                />
              </div>
              {['subject', 'course', 'lesson'].includes(selected.kind) &&
                detailVisited.has('exercises') && (
                  <div
                    role="tabpanel"
                    id="planning-detail-exercises-panel"
                    aria-labelledby="planning-detail-exercises-tab"
                    hidden={detailSection !== 'exercises'}
                  >
                    <Suspense fallback={<p role="status">Carregando exercícios…</p>}>
                      <Exercises
                        key={`exercises-${selected.id}`}
                        contextId={selected.id}
                        items={items}
                      />
                    </Suspense>
                  </div>
                )}
              {selected.kind !== 'topic' && (
                <section
                  className="curr-children"
                  role="tabpanel"
                  id="planning-detail-contents-panel"
                  aria-labelledby="planning-detail-contents-tab"
                  hidden={detailSection !== 'contents'}
                >
                  <div className="curr-section-heading">
                    <h2>
                      {nextKind(selected.kind)
                        ? `${labels[nextKind(selected.kind)!]} · ${children.length}`
                        : 'Conteúdos'}
                    </h2>
                  </div>
                  <div className="curr-cards">{children.map(card)}</div>
                  {!children.length && <p className="curr-muted">Nenhum conteúdo.</p>}
                </section>
              )}
            </div>
          )}
        </main>
      </div>
      {dialog && (
        <ItemDialog
          key={`${dialog.item?.id || 'new'}-${dialog.kind}`}
          {...dialog}
          items={items}
          onClose={() => setDialog(null)}
          onSubmit={dialogSubmit}
        />
      )}
      {error && (
        <div className="toast" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Fechar aviso" onClick={() => setError('')}>
            <X size={17} />
          </button>
        </div>
      )}
    </div>
  )
}
