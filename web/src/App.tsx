import { Dashboard } from './features/dashboard/Dashboard'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Plus,
  Search,
  LogOut,
  Settings2,
  Menu,
  X,
  ChevronRight,
  FileText,
  Pin,
  PinOff,
  Trash2,
  Save,
  CheckCircle2,
  AlertCircle,
  Clock3,
  Tags,
  Paperclip,
  ArrowRight,
  Download,
  Upload,
  Cloud,
  BookMarked,
  MoreHorizontal,
  ShieldCheck,
  Sparkles,
  Sun,
  Moon
} from 'lucide-react'
import { api, download } from './api'
import type { NoteDoc, Page, PageMeta, Stats, User } from './api'
import { EditorPane } from './EditorPane'
import { AppSidebar, SidebarProfile } from './components/AppSidebar'
import { Logo } from './components/Logo'
import { Login } from './features/auth/Login'
import { TreeItem } from './features/library/PageTree'
import { iconFor } from './features/library/presentation'
import { StatCard } from './features/dashboard/StatCard'

const CurriculumWorkspace = lazy(() =>
  import('./features/curriculum/CurriculumWorkspace').then((module) => ({
    default: module.CurriculumWorkspace
  }))
)

type AuthStatus = { setupNeeded: boolean; user: User | null }
type SaveStatus = 'saved' | 'saving' | 'error'
const defaultStats: Stats = { pages: 0, tags: 0, updatedThisWeek: 0, attachments: 0 }
const focusAreas = ['Programação', 'Infraestrutura', 'Redes', 'IoT'].map(
  (name) => [name, iconFor(name)] as const
)
const formatDate = (value: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(
    new Date(value)
  )
export default function App() {
  const [showFullDashboard, setShowFullDashboard] = useState(false)
  const [curriculumInitialId, setCurriculumInitialId] = useState<string | undefined>()
  const [showCurriculum, setShowCurriculum] = useState(false)
  const [auth, setAuth] = useState<AuthStatus | null>(null),
    [authLoading, setAuthLoading] = useState(true)
  const [pages, setPages] = useState<PageMeta[]>([]),
    [current, setCurrent] = useState<Page | null>(null),
    [selected, setSelected] = useState<string | null>(null)
  const [query, setQuery] = useState(''),
    [searchResults, setSearchResults] = useState<PageMeta[]>([]),
    [tagFilter, setTagFilter] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set()),
    [saveState, setSaveState] = useState<SaveStatus>('saved')
  const [alert, setAlert] = useState(''),
    [loadingPage, setLoadingPage] = useState(false),
    [stats, setStats] = useState<Stats>(defaultStats)
  const [settings, setSettings] = useState(false),
    [showRight, setShowRight] = useState(true),
    [mobileSidebar, setMobileSidebar] = useState(false),
    [mobileDetails, setMobileDetails] = useState(false)
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('lm-study-theme') === 'dark' ? 'dark' : 'light'
  )
  const [tagText, setTagText] = useState(''),
    [restoreBusy, setRestoreBusy] = useState(false)
  const pending = useRef<Map<string, { partial: Partial<Page>; timer: number }>>(new Map()),
    saving = useRef<Map<string, Promise<void>>>(new Map()),
    activeId = useRef<string | null>(null),
    importRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('lm-study-theme', theme)
  }, [theme])
  const message = (str: string) => {
    setAlert(str)
    window.setTimeout(() => setAlert(''), 6500)
  }
  const refreshList = useCallback(async () => {
    const [list, kpis] = await Promise.all([
      api<{ pages: PageMeta[] }>('/pages'),
      api<Stats>('/stats')
    ])
    setPages(list.pages)
    setStats(kpis)
  }, [])
  useEffect(() => {
    api<AuthStatus>('/auth/status')
      .then(setAuth)
      .catch((e) => message(e.message))
      .finally(() => setAuthLoading(false))
  }, [])
  useEffect(() => {
    if (auth?.user) void refreshList().catch((e) => message(e.message))
  }, [auth?.user?.id, refreshList])
  useEffect(() => {
    if (!auth?.user || !query.trim()) {
      setSearchResults([])
      return
    }
    const timer = window.setTimeout(() => {
      void api<{ pages: PageMeta[] }>(`/pages?search=${encodeURIComponent(query)}`)
        .then((r) => setSearchResults(r.pages))
        .catch((e) => message(e.message))
    }, 270)
    return () => window.clearTimeout(timer)
  }, [query, auth?.user?.id])
  const flush = useCallback(async (id: string): Promise<boolean> => {
    const item = pending.current.get(id)
    if (!item) {
      const inFlight = saving.current.get(id)
      if (inFlight) {
        try {
          await inFlight
          return true
        } catch {
          return false
        }
      }
      return true
    }
    window.clearTimeout(item.timer)
    pending.current.delete(id)
    if (activeId.current === id) setSaveState('saving')
    const previous = saving.current.get(id)
    const task = (previous || Promise.resolve())
      .catch(() => {})
      .then(async () => {
        const result = await api<{ page: Page }>(`/pages/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(item.partial)
        })
        setPages((prev) =>
          prev.map((p) =>
            p.id === id
              ? {
                  ...p,
                  title: result.page.title,
                  parentId: result.page.parentId,
                  pinned: result.page.pinned,
                  tags: result.page.tags,
                  updatedAt: result.page.updatedAt,
                  preview: result.page.plainText.slice(0, 180)
                }
              : p
          )
        )
      })
    saving.current.set(id, task)
    try {
      await task
      if (activeId.current === id) setSaveState('saved')
      return true
    } catch (e) {
      pending.current.set(id, { ...item, timer: 0 })
      setSaveState('error')
      message(e instanceof Error ? e.message : 'Falha ao salvar')
      return false
    } finally {
      if (saving.current.get(id) === task) saving.current.delete(id)
    }
  }, [])
  const queueSave = useCallback(
    (id: string, partial: Partial<Page>) => {
      const prev = pending.current.get(id)
      if (prev) window.clearTimeout(prev.timer)
      const merged = { ...prev?.partial, ...partial }
      const timer = window.setTimeout(() => {
        void flush(id)
      }, 750)
      pending.current.set(id, { partial: merged, timer })
      setSaveState('saving')
    },
    [flush]
  )
  useEffect(() => {
    const handle = (e: BeforeUnloadEvent) => {
      if (pending.current.size) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    const keyboard = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (activeId.current) void flush(activeId.current)
      }
    }
    window.addEventListener('beforeunload', handle)
    window.addEventListener('keydown', keyboard)
    return () => {
      window.removeEventListener('beforeunload', handle)
      window.removeEventListener('keydown', keyboard)
    }
  }, [flush])
  const openPage = async (id: string) => {
    if (selected && !(await flush(selected))) return
    activeId.current = id
    setSelected(id)
    setLoadingPage(true)
    setMobileSidebar(false)
    setMobileDetails(false)
    setSaveState('saved')
    try {
      const p = await api<{ page: Page }>(`/pages/${id}`)
      setCurrent(p.page)
      setTagText(p.page.tags.join(', '))
    } catch (e) {
      message(e instanceof Error ? e.message : 'Página não carregada')
      setSelected(null)
      activeId.current = null
    } finally {
      setLoadingPage(false)
    }
  }
  const goHome = async () => {
    if (selected && !(await flush(selected))) return
    activeId.current = null
    setSelected(null)
    setCurrent(null)
    setShowFullDashboard(false)
    setMobileSidebar(false)
    setMobileDetails(false)
  }
  const addPage = async (parentId: string | null = null) => {
    if (selected && !(await flush(selected))) return
    try {
      const r = await api<{ page: Page }>('/pages', {
        method: 'POST',
        body: JSON.stringify({ title: 'Nova página', parentId })
      })
      await refreshList()
      activeId.current = r.page.id
      setSelected(r.page.id)
      setCurrent(r.page)
      setTagText('')
      setSaveState('saved')
      setMobileSidebar(false)
      setMobileDetails(false)
      if (parentId) {
        const s = new Set(collapsed)
        s.delete(parentId)
        setCollapsed(s)
      }
    } catch (e) {
      message(e instanceof Error ? e.message : 'Não foi possível criar a página')
    }
  }
  const updatePage = (partial: Partial<Page>) => {
    if (!current) return
    setCurrent((p) => (p ? { ...p, ...partial } : p))
    if (partial.title !== undefined)
      setPages((p) => p.map((x) => (x.id === current.id ? { ...x, title: partial.title! } : x)))
    queueSave(current.id, partial)
  }
  const removePage = async () => {
    if (!current) return
    if (
      !confirm(
        `Excluir "${current.title}"? As subpáginas serão movidas para a raiz. Esta ação não pode ser desfeita.`
      )
    )
      return
    const id = current.id
    try {
      pending.current.delete(id)
      await api(`/pages/${id}`, { method: 'DELETE' })
      activeId.current = null
      setSelected(null)
      setCurrent(null)
      await refreshList()
      message('Página excluída. As subpáginas foram preservadas.')
    } catch (e) {
      message(e instanceof Error ? e.message : 'Falha ao excluir')
    }
  }
  const logout = async () => {
    if (selected && !(await flush(selected))) return
    try {
      await api('/auth/logout', { method: 'POST' })
      setAuth({ setupNeeded: false, user: null })
      setPages([])
      setCurrent(null)
      setSelected(null)
      setSettings(false)
    } catch (e) {
      message(e instanceof Error ? e.message : 'Erro')
    }
  }
  const backup = async () => {
    try {
      await download('/backup', `lm-study-hub-backup-${new Date().toISOString().slice(0, 10)}.json`)
    } catch (e) {
      message(e instanceof Error ? e.message : 'Falha ao exportar')
    }
  }
  const importBackup = async (file: File) => {
    if (
      !confirm(
        'Importar este backup e ADICIONAR as páginas atuais? Isso não apaga o conteúdo existente, mas poderá duplicar páginas.'
      )
    )
      return
    setRestoreBusy(true)
    try {
      const body = await file.text()
      const data = await api<{
        importedPages: number
        importedImages: number
        importedCurriculum?: number
      }>('/backup/import', {
        method: 'POST',
        body,
        headers: { 'content-type': 'application/json' }
      })
      await refreshList()
      message(
        `Importação concluída: ${data.importedPages} páginas e ${data.importedImages} imagens e ${data.importedCurriculum || 0} itens de currículo.`
      )
      setSettings(false)
    } catch (e) {
      message(e instanceof Error ? e.message : 'Importação falhou')
    } finally {
      setRestoreBusy(false)
    }
  }
  const filtered = useMemo(() => {
    const src = query.trim() ? searchResults : pages
    return tagFilter ? src.filter((p) => p.tags.includes(tagFilter)) : src
  }, [query, searchResults, pages, tagFilter])
  const roots = filtered
    .filter((p) => !p.parentId || !filtered.some((x) => x.id === p.parentId))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title))
  const tags = useMemo(
    () => [...new Set(pages.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b)),
    [pages]
  )
  const recent = useMemo(
    () => [...pages].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6),
    [pages]
  )
  if (authLoading)
    return (
      <div className="full-loading">
        <Logo />
        <div className="pulse-circle" />
        Carregando sua biblioteca…
      </div>
    )
  if (!auth?.user)
    return (
      <Login
        setupNeeded={auth?.setupNeeded ?? false}
        onAuth={(user) => setAuth({ setupNeeded: false, user })}
      />
    )
  if (showCurriculum)
    return (
      <Suspense fallback={<div className="full-loading">Abrindo currículo…</div>}>
        <CurriculumWorkspace
          initialItemId={curriculumInitialId}
          username={auth.user.username}
          theme={theme}
          onTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onExit={() => {
            setShowFullDashboard(false)
            setCurriculumInitialId(undefined)
            setShowCurriculum(false)
            void goHome()
            void refreshList().catch((e) => message(e.message))
          }}
          onDashboard={() => {
            setShowCurriculum(false)
            setCurriculumInitialId(undefined)
            activeId.current = null
            setSelected(null)
            setCurrent(null)
            setShowFullDashboard(true)
          }}
          onOpenNote={(id) => {
            setShowFullDashboard(false)
            setCurriculumInitialId(undefined)
            setShowCurriculum(false)
            void openPage(id)
          }}
        />
      </Suspense>
    )
  if (showFullDashboard && !selected)
    return (
      <Dashboard
        username={auth.user.username}
        theme={theme}
        onTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onLegacy={() => void goHome()}
        onCurriculum={(id) => {
          setCurriculumInitialId(id)
          setShowCurriculum(true)
        }}
      />
    )
  return (
    <div className="app-shell">
      <AppSidebar
        active="library"
        open={mobileSidebar}
        onClose={() => setMobileSidebar(false)}
        onLibrary={() => void goHome()}
        onCurriculum={() =>
          void (async () => {
            if (selected && !(await flush(selected))) return
            setShowCurriculum(true)
            setMobileSidebar(false)
          })()
        }
        onDashboard={() =>
          void (async () => {
            if (selected && !(await flush(selected))) return
            activeId.current = null
            setSelected(null)
            setCurrent(null)
            setShowFullDashboard(true)
            setMobileSidebar(false)
          })()
        }
        footer={
          <SidebarProfile
            username={auth.user.username}
            actions={
              <button className="icon-btn" title="Configurações" onClick={() => setSettings(true)}>
                <Settings2 size={18} />
              </button>
            }
          />
        }
      >
        <div className="sidebar-search">
          <Search size={17} />
          <input
            aria-label="Buscar páginas"
            placeholder="Buscar em tudo..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button title="Limpar busca" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </div>
        <div className="sidebar-section-title">
          <span>MINHA BIBLIOTECA</span>
          <button className="icon-btn sm" title="Nova página" onClick={() => void addPage()}>
            <Plus size={18} />
          </button>
        </div>
        <div className="tree-list">
          {roots.length ? (
            roots.map((p) =>
              query || tagFilter ? (
                <div
                  key={p.id}
                  className={`tree-item search-tree-item ${selected === p.id ? 'selected' : ''}`}
                >
                  <button className="tree-select" onClick={() => void openPage(p.id)}>
                    <FileText size={16} />
                    <span>{p.title}</span>
                  </button>
                </div>
              ) : (
                <TreeItem
                  key={p.id}
                  page={p}
                  pages={pages}
                  depth={0}
                  selected={selected}
                  onSelect={(id) => void openPage(id)}
                  onAdd={(id) => void addPage(id)}
                  collapsed={collapsed}
                  setCollapsed={setCollapsed}
                />
              )
            )
          ) : (
            <div className="empty-mini">Nenhuma página encontrada.</div>
          )}
        </div>
        <div className="sidebar-section-title tags-title">
          <span>ETIQUETAS</span>
          <Tags size={14} />
        </div>
        <div className="tag-cloud">
          <button
            className={`tag-pill ${!tagFilter ? 'tag-active' : ''}`}
            onClick={() => setTagFilter('')}
          >
            Todas
          </button>
          {tags.slice(0, 20).map((t) => (
            <button
              key={t}
              className={`tag-pill ${tagFilter === t ? 'tag-active' : ''}`}
              onClick={() => setTagFilter(tagFilter === t ? '' : t)}
            >
              {t}
            </button>
          ))}
        </div>
      </AppSidebar>
      {mobileDetails && (
        <div className="mobile-shade details-shade" onClick={() => setMobileDetails(false)} />
      )}
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-btn mobile-only"
              aria-label="Abrir menu"
              onClick={() => setMobileSidebar(true)}
            >
              <Menu size={20} />
            </button>
            <span className="breadcrumb">
              <span>Minha biblioteca</span>
              <ChevronRight size={14} />
              <strong>{current ? current.title : 'Início'}</strong>
            </span>
          </div>
          <div className="topbar-actions">
            {current && (
              <span className={`save-badge ${saveState}`} title="Salvamento automático">
                {saveState === 'saved' ? (
                  <CheckCircle2 size={15} />
                ) : saveState === 'saving' ? (
                  <Save size={15} />
                ) : (
                  <AlertCircle size={15} />
                )}{' '}
                {saveState === 'saved'
                  ? 'Salvo'
                  : saveState === 'saving'
                    ? 'Salvando…'
                    : 'Erro ao salvar'}
              </span>
            )}
            <button
              className="icon-btn"
              title="Trocar tema"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            {current && (
              <button
                className={`icon-btn ${showRight ? 'active-action' : ''}`}
                title="Detalhes da página"
                onClick={() => {
                  if (window.matchMedia('(max-width: 840px)').matches) {
                    setMobileDetails((v) => !v)
                    setShowRight(true)
                  } else setShowRight((v) => !v)
                }}
              >
                <MoreHorizontal size={21} />
              </button>
            )}
            <button className="icon-btn" title="Configurações" onClick={() => setSettings(true)}>
              <Settings2 size={19} />
            </button>
          </div>
        </header>
        {!selected ? (
          <main className="dashboard-main">
            <div className="dashboard-inner">
              <div className="dash-overline">SEU ESPAÇO DE ESTUDO</div>
              <div className="welcome-row">
                <div>
                  <h1>Sua biblioteca</h1>
                  <p>
                    Suas notas, referências e descobertas em um só lugar. Continue de onde parou.
                  </p>
                </div>
                <button className="btn primary new-cta" onClick={() => void addPage()}>
                  <Plus size={18} /> Nova página
                </button>
              </div>
              <div className="stat-grid">
                <StatCard
                  icon={FileText}
                  value={stats.pages}
                  label="Páginas"
                  detail="Sua biblioteca"
                />
                <StatCard
                  icon={Tags}
                  value={stats.tags}
                  label="Etiquetas"
                  detail="Assuntos organizados"
                />
                <StatCard
                  icon={Clock3}
                  value={stats.updatedThisWeek}
                  label="Recentes"
                  detail="Editadas nos últimos 7 dias"
                />
                <StatCard
                  icon={Paperclip}
                  value={stats.attachments}
                  label="Imagens"
                  detail="Anexadas às notas"
                />
              </div>
              <div className="home-content-grid">
                <section className="surface-section">
                  <div className="section-heading">
                    <div>
                      <span className="small-eyebrow">CONTINUE DE ONDE PAROU</span>
                      <h2>Suas páginas recentes</h2>
                    </div>
                    <Clock3 size={20} />
                  </div>
                  <div className="recent-list">
                    {recent.length ? (
                      recent.map((p) => {
                        const Icon = iconFor(p.title)
                        return (
                          <button
                            key={p.id}
                            className="recent-item"
                            onClick={() => void openPage(p.id)}
                          >
                            <span className="recent-icon">
                              <Icon size={18} />
                            </span>
                            <span className="recent-text">
                              <strong>{p.title}</strong>
                              <small>{p.preview?.slice(0, 90) || 'Sua página de estudos'}</small>
                            </span>
                            <span className="recent-date">{formatDate(p.updatedAt)}</span>
                            <ChevronRight size={17} />
                          </button>
                        )
                      })
                    ) : (
                      <div className="empty-mini">Você ainda não criou páginas.</div>
                    )}
                  </div>
                </section>
                <section className="surface-section focus-section">
                  <div className="section-heading">
                    <div>
                      <span className="small-eyebrow">SEU FOCO</span>
                      <h2>Base permanente</h2>
                    </div>
                    <BookMarked size={21} />
                  </div>
                  <p className="focus-intro">
                    Acesse suas áreas de estudo e reúna suas referências.
                  </p>
                  <div className="focus-list">
                    {focusAreas.map(([name, Icon]) => (
                      <button
                        key={name}
                        onClick={() => {
                          const p = pages.find((p) => p.title === name)
                          p ? void openPage(p.id) : void addPage()
                        }}
                      >
                        <span className="focus-icon">
                          <Icon size={19} />
                        </span>
                        <span>{name}</span>
                        <ArrowRight size={16} />
                      </button>
                    ))}
                  </div>
                  <div className="focus-note">
                    <Sparkles size={17} />
                    <span>Organize disciplinas, cursos e aulas no Plano de ensino.</span>
                  </div>
                </section>
              </div>
              <button className="home-plan-link" onClick={() => setShowCurriculum(true)}>
                <BookMarked size={20} />
                <span>
                  <strong>Seu próximo passo</strong>
                  <small>Organize objetivos e acompanhe seus estudos no Plano de ensino.</small>
                </span>
                <ArrowRight size={18} />
              </button>
              <footer className="page-footer">
                LM Study Hub · Sua base de conhecimento, suas regras.
              </footer>
            </div>
          </main>
        ) : (
          <div className="editor-layout">
            <main className="note-main">
              {loadingPage || !current ? (
                <div className="note-loading">Abrindo nota…</div>
              ) : (
                <div className="note-inner">
                  <div className="note-eyebrow">
                    <span className="dot-icon" /> PÁGINA DE ESTUDO{' '}
                    <span className="note-updated">
                      Atualizada em {formatDate(current.updatedAt)}
                    </span>
                  </div>
                  <input
                    className="note-title"
                    aria-label="Título da página"
                    value={current.title}
                    maxLength={160}
                    onChange={(e) => updatePage({ title: e.target.value })}
                    placeholder="Título da página"
                  />
                  <div className="note-tags">
                    {current.tags.map((t) => (
                      <span className="inline-tag" key={t}>
                        {t}
                      </span>
                    ))}
                    {!current.tags.length && (
                      <span>
                        Adicione etiquetas no painel de detalhes para organizar esta página.
                      </span>
                    )}
                  </div>
                  <EditorPane
                    key={current.id}
                    content={current.content}
                    onError={message}
                    onChange={(doc: NoteDoc) => updatePage({ content: doc })}
                  />
                  <div className="note-bottom">
                    <ShieldCheck size={15} /> Seu texto é salvo automaticamente neste servidor.
                  </div>
                </div>
              )}
            </main>
            {current && showRight && (
              <aside className={`right-panel ${mobileDetails ? 'mobile-details-visible' : ''}`}>
                <div className="right-title">
                  <span>DETALHES DA PÁGINA</span>
                  <button
                    className="icon-btn"
                    title="Fechar detalhes"
                    onClick={() => {
                      setShowRight(false)
                      setMobileDetails(false)
                    }}
                  >
                    <X size={17} />
                  </button>
                </div>
                <div className="right-section">
                  <label>LOCALIZAÇÃO</label>
                  <select
                    value={current.parentId || ''}
                    onChange={(e) => updatePage({ parentId: e.target.value || null })}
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
                  <small>Organize suas notas em páginas e subpáginas.</small>
                </div>
                <div className="right-section">
                  <label>ETIQUETAS</label>
                  <textarea
                    value={tagText}
                    rows={3}
                    onChange={(e) => setTagText(e.target.value)}
                    onBlur={() =>
                      updatePage({
                        tags: [
                          ...new Set(
                            tagText
                              .split(',')
                              .map((x) => x.trim())
                              .filter(Boolean)
                          )
                        ].slice(0, 16)
                      })
                    }
                    placeholder="Linux, Python, Revisão"
                  />
                  <small>Separe por vírgulas. Até 16 etiquetas.</small>
                </div>
                <div className="right-section">
                  <label>DESTAQUE</label>
                  <button
                    className="option-line"
                    onClick={() => updatePage({ pinned: !current.pinned })}
                  >
                    {current.pinned ? <PinOff size={17} /> : <Pin size={17} />}{' '}
                    {current.pinned ? 'Remover dos fixados' : 'Fixar na biblioteca'}
                  </button>
                </div>
                <div className="right-section">
                  <label>HIERARQUIA</label>
                  <button className="option-line" onClick={() => void addPage(current.id)}>
                    <Plus size={17} /> Criar subpágina
                  </button>
                </div>
                <div className="right-section">
                  <label>EXPORTAR</label>
                  <button
                    className="option-line"
                    onClick={() => {
                      void download(
                        `/pages/${current.id}/markdown`,
                        `${current.title.replace(/\W+/g, '-')}.md`
                      ).catch((e) => message(e.message))
                    }}
                  >
                    <Download size={17} /> Baixar Markdown
                  </button>
                </div>
                <div className="right-section delete-area">
                  <button className="option-line danger" onClick={() => void removePage()}>
                    <Trash2 size={17} /> Excluir página
                  </button>
                </div>
                <div className="right-bottom">
                  <Cloud size={16} /> Armazenada no seu servidor
                </div>
              </aside>
            )}
          </div>
        )}
      </div>
      {alert && (
        <div role="status" className="toast">
          <AlertCircle size={19} />
          <span>{alert}</span>
          <button onClick={() => setAlert('')}>
            <X size={15} />
          </button>
        </div>
      )}
      {settings && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSettings(false)
          }}
        >
          <div className="settings-modal">
            <div className="modal-heading">
              <span className="modal-icon">
                <Settings2 size={21} />
              </span>
              <div>
                <h2>Configurações e dados</h2>
                <p>Sua biblioteca, sempre sob seu controle.</p>
              </div>
              <button className="icon-btn" onClick={() => setSettings(false)}>
                <X size={19} />
              </button>
            </div>
            <section className="settings-block">
              <h3>
                <Download size={18} /> Backup completo
              </h3>
              <p>
                Exporte suas páginas, currículo, vínculos e imagens em um arquivo JSON. Para mais de
                40 MB de imagens, copie também o diretório <code>data/</code> no servidor.
              </p>
              <button className="btn secondary" onClick={() => void backup()}>
                <Download size={17} /> Exportar backup
              </button>
            </section>
            <section className="settings-block">
              <h3>
                <Upload size={18} /> Importar backup
              </h3>
              <p>
                A importação adiciona as páginas do arquivo e preserva as que já existem. Ela pode
                criar cópias de conteúdos antigos.
              </p>
              <button
                className="btn secondary"
                disabled={restoreBusy}
                onClick={() => importRef.current?.click()}
              >
                <Upload size={17} /> {restoreBusy ? 'Importando…' : 'Selecionar backup JSON'}
              </button>
              <input
                ref={importRef}
                hidden
                type="file"
                accept="application/json,.json"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void importBackup(file)
                  e.target.value = ''
                }}
              />
            </section>
            <section className="settings-block">
              <h3>
                <Sun size={18} /> Aparência
              </h3>
              <div className="theme-choices">
                <button
                  className={`btn ${theme === 'dark' ? 'primary' : 'secondary'}`}
                  onClick={() => setTheme('dark')}
                >
                  <Moon size={16} /> Escuro
                </button>
                <button
                  className={`btn ${theme === 'light' ? 'primary' : 'secondary'}`}
                  onClick={() => setTheme('light')}
                >
                  <Sun size={16} /> Claro
                </button>
              </div>
            </section>
            <div className="modal-bottom">
              <span>
                Conectado como <strong>{auth.user.username}</strong>
              </span>
              <button className="btn quiet" onClick={() => void logout()}>
                <LogOut size={16} /> Sair
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
