import { Importer } from '../curriculum-import/Importer'
import { Learning } from '../assessment/Learning'
import { Exercises } from '../exercises/Exercises'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { PrimarySidebar, SidebarProfile } from '../../components/AppSidebar'
import {
  AppShell,
  AssistantPanelToggle,
  CatChatToggle,
  LeftPanelToggle,
  Workspace
} from '../../components/WorkspaceLayout'
import { iconForCurriculum } from '../../components/icons'
import { CurriculumTree } from './CurriculumTree'
import { CurriculumEditor } from './CurriculumEditor'
import { ItemDialog } from './ItemDialog'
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

type Props = {
  initialItemId?: string
  username: string
  theme: 'dark' | 'light'
  onTheme: () => void
  onSettings?: () => void
  onExit: () => void
  onDashboard: () => void
  onOpenNote: (id: string) => void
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
  username,
  theme,
  onTheme,
  onSettings,
  onExit,
  onDashboard,
  onOpenNote
}: Props) {
  const [section, setSection] = useState<'overview' | 'learning' | 'exercises' | 'import'>(
    'overview'
  )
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
  const subjects = items.filter((item) => item.kind === 'subject').sort(sortItems)
  const topicCount = items.filter((item) => item.kind === 'topic').length,
    mastered = items.filter((item) => item.kind === 'topic' && item.status === 'mastered').length
  const tags = [...new Set(items.flatMap((item) => item.tags))].sort((a, b) => a.localeCompare(b))
  async function open(id: string | null) {
    const request = ++navigation.current
    if (!(await guard.current()) || request !== navigation.current) {
      if (request === navigation.current) setBusy(false)
      return
    }
    if (!id) setSection('overview')
    setBusy(true)
    try {
      const detail = id ? (await api<{ item: Detail }>(`/curriculum/items/${id}`)).item : null
      if (request === navigation.current) {
        selectedId.current = id
        setSelected(detail)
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
        <p>{item.description || 'Organize objetivos, aulas e atividades.'}</p>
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
    <AppShell className="curr-shell">
      <PrimarySidebar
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
        footer={
          <SidebarProfile
            username={username}
            actions={
              onSettings ? (
                <button className="icon-btn" title="Configurações" onClick={onSettings}>
                  <Settings2 size={18} />
                </button>
              ) : undefined
            }
          />
        }
      >
        <div className="curr-search">
          <Search size={16} />
          <input
            data-global-search
            aria-label="Buscar no currículo"
            placeholder="Buscar título, texto ou tag…"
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
            <label>
              Tag
              <select
                value={filters.tag}
                onChange={(event) =>
                  setFilters((previous) => ({ ...previous, tag: event.target.value }))
                }
              >
                <option value="">Todas</option>
                {tags.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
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
          <span>PLANO DE ENSINO</span>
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
      </PrimarySidebar>
      <Workspace>
        <header className="topbar curr-topbar">
          <button
            type="button"
            className="icon-btn curr-mobile"
            aria-label="Abrir menu"
            aria-controls="app-sidebar"
            aria-expanded={sidebar}
            onClick={() => setSidebar(true)}
          >
            <Menu size={20} />
          </button>
          <LeftPanelToggle />
          <nav className="curr-breadcrumbs" aria-label="Caminho do conteúdo">
            <button type="button" onClick={() => void open(null)}>
              Plano de ensino
            </button>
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
          <div className="curr-top-actions">
            <CatChatToggle />
            <AssistantPanelToggle />
            <button
              type="button"
              className="icon-btn"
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
              <Download size={18} />
            </button>
            <button type="button" className="icon-btn" aria-label="Trocar tema" onClick={onTheme}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            {onSettings && (
              <button
                type="button"
                className="icon-btn"
                title="Configurações"
                onClick={onSettings}
              >
                <Settings2 size={18} />
              </button>
            )}
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="curr-main" aria-busy={busy || loading}>
          {!selected ? (
            <div className="curr-content">
              <div className="curr-kicker">FORMAÇÃO CONTÍNUA</div>
              <div className="curr-heading">
                <div>
                  <h1>Seu plano de ensino</h1>
                  <p>
                    Organize suas áreas, defina objetivos e acompanhe cada etapa dos seus estudos.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy}
                  onClick={() => void showCreate('area', null)}
                >
                  <Plus size={17} /> Nova área
                </button>
              </div>
              <div className="curr-summary">
                <span>
                  <strong>{items.filter((item) => item.kind === 'area').length}</strong> áreas
                </span>
                <span>
                  <strong>{subjects.length}</strong> disciplinas
                </span>
                <span>
                  <strong>{items.filter((item) => item.kind === 'course').length}</strong> cursos /
                  trilhas
                </span>
                <span>
                  <strong>
                    {mastered}/{topicCount}
                  </strong>{' '}
                  tópicos dominados
                </span>
              </div>
              <nav className="curr-sections" aria-label="Seções do plano de ensino">
                {(
                  [
                    ['overview', 'Conteúdos'],
                    ['learning', 'Avaliações e revisões'],
                    ['exercises', 'Exercícios'],
                    ['import', 'Importar e exportar']
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-current={section === id ? 'page' : undefined}
                    onClick={() => setSection(id)}
                  >
                    {label}
                  </button>
                ))}
              </nav>
              <section hidden={section !== 'overview'} aria-label="Conteúdos do plano">
                <div className="curr-section-heading">
                  <div>
                    <h2>Áreas de conhecimento</h2>
                    <p className="curr-muted">
                      Escolha uma área para explorar disciplinas, cursos e aulas.
                    </p>
                  </div>
                  <span className="curr-count">{children.length} áreas</span>
                </div>
                <div className="curr-cards">{children.map(card)}</div>
                {!loading && !children.length && (
                  <p className="curr-empty">
                    Crie sua primeira área de conhecimento para começar a organizar seu plano.
                  </p>
                )}
                <h2>Disciplinas</h2>
                <div className="curr-cards">{subjects.map(card)}</div>
                {!subjects.length && (
                  <p className="curr-empty">Abra uma área e adicione sua primeira disciplina.</p>
                )}
              </section>
              <div hidden={section !== 'learning'}>
                <Learning items={items} onChange={reload} />
              </div>
              <div hidden={section !== 'exercises'}>
                <Exercises contextId={null} items={items} />
              </div>
              <div hidden={section !== 'import'}>
                <Importer items={items} onImported={reload} />
              </div>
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
              {['subject', 'course', 'lesson'].includes(selected.kind) && (
                <Exercises key={`exercises-${selected.id}`} contextId={selected.id} items={items} />
              )}
              {selected.kind !== 'topic' && (
                <section className="curr-children">
                  <div className="curr-section-heading">
                    <h2>
                      {nextKind(selected.kind)
                        ? `${labels[nextKind(selected.kind)!]} · ${children.length}`
                        : 'Conteúdos'}
                    </h2>
                    <Progress item={byId.get(selected.id) || selected} />
                  </div>
                  <div className="curr-cards">{children.map(card)}</div>
                  {!children.length && (
                    <p className="curr-muted">
                      Nenhum conteúdo aqui ainda. Use o botão de criação acima.
                    </p>
                  )}
                </section>
              )}
            </div>
          )}
        </main>
      </Workspace>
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
    </AppShell>
  )
}
