import { KnowledgeDialog } from './features/library/KnowledgeDialog'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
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
import { PrimarySidebar, SidebarProfile } from './components/AppSidebar'
import {
  AppShell,
  AssistantPanelToggle,
  CatChatToggle,
  LeftPanelToggle,
  Workspace,
  WorkspaceLayout
} from './components/WorkspaceLayout'
import { Logo } from './components/Logo'
import { Login } from './features/auth/Login'
import { TreeItem } from './features/library/PageTree'
import { iconFor } from './features/library/presentation'
import { StatCard } from './features/dashboard/StatCard'
import { SaveQueue } from './features/library/saveQueue'
import { AsyncFeature } from './components/AsyncFeature'
import { Dialog } from './components/Dialog'
import { LoadingState } from './components/LoadingState'
import { DetailsPanel, NoteDetailsToggle } from './components/DetailsPanel'
import { AIProvider } from './features/ai/AIContext'
import { ChatProvider, useCatChat } from './features/chat/ChatContext'

const loadKnowledge = () => import('./features/knowledge/KnowledgeWorkspace').then(m=>({default:m.KnowledgeWorkspace}))

const loadDashboard = () =>
  import('./features/dashboard/Dashboard').then((module) => ({ default: module.Dashboard }))

const loadCurriculum = () =>
  import('./features/curriculum/CurriculumWorkspace').then((module) => ({
    default: module.CurriculumWorkspace
  }))

const loadCatChat = () =>
  import('./features/chat/CatChatWorkspace').then((module) => ({
    default: module.CatChatWorkspace
  }))

const loadAISettings = () =>
  import('./features/ai/AIPanel').then((module) => ({ default: module.AISettingsSection }))

const loadChatSettings = () =>
  import('./features/chat/ChatPrimitives').then((module) => ({
    default: module.ChatSettingsSection
  }))

function HubCenter({
  renderStudy,
  username,
  theme,
  onTheme,
  onSettings,
  onLibrary,
  onCurriculum,
  onDashboard
}: {
  renderStudy: () => ReactNode
  username: string
  theme: 'dark' | 'light'
  onTheme: () => void
  onSettings: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
}) {
  const chat = useCatChat()
  if (chat.expandedOpen) {
    return (
      <AsyncFeature
        loader={loadCatChat}
        label="Cat Chat"
        onExit={() => {
          chat.exitExpanded()
          onLibrary()
        }}
      >
        {(CatChatWorkspace) => (
          <CatChatWorkspace
            username={username}
            theme={theme}
            onTheme={onTheme}
            onSettings={onSettings}
            onLibrary={onLibrary}
            onCurriculum={onCurriculum}
            onDashboard={onDashboard}
          />
        )}
      </AsyncFeature>
    )
  }
  return <>{renderStudy()}</>
}

type AuthStatus = {
  setupNeeded: boolean
  user: User | null
  mode?: 'PERSONAL_LOCAL' | 'AUTHENTICATED'
}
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
  const [searchBusy, setSearchBusy] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set()),
    [saveState, setSaveState] = useState<SaveStatus>('saved')
  const [alert, setAlert] = useState(''),
    [loadingPage, setLoadingPage] = useState(false),
    [stats, setStats] = useState<Stats>(defaultStats)
  const [settings, setSettings] = useState(false),
    [chatSettingsOpen, setChatSettingsOpen] = useState(false),
    [showRight, setShowRight] = useState(true),
    [mobileSidebar, setMobileSidebar] = useState(false),
    [mobileDetails, setMobileDetails] = useState(false)
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('lm-study-theme') === 'dark' ? 'dark' : 'light'
  )
  const [tagText, setTagText] = useState(''),
    [restoreBusy, setRestoreBusy] = useState(false)
  const [intelligence,setIntelligence]=useState(()=>!!new URLSearchParams(location.search).get('document'))
  const [knowledge, setKnowledge] = useState<'history' | 'trash' | null>(null)
  const versions = useRef(new Map<string, string>())
  const [editorGeneration, setEditorGeneration] = useState(0)
  const [backupBusy, setBackupBusy] = useState(false)
  const activeId = useRef<string | null>(null),
    importRef = useRef<HTMLInputElement>(null)
  const pageRequest = useRef(0)
  const alertTimer = useRef<number | undefined>(undefined)
  const saves = useRef<SaveQueue<Page, Page> | null>(null)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('lm-study-theme', theme)
  }, [theme])
  const message = (str: string) => {
    window.clearTimeout(alertTimer.current)
    setAlert(str)
    alertTimer.current = window.setTimeout(() => setAlert(''), 6500)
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
      setSearchBusy(false)
      return
    }
    const controller = new AbortController()
    setSearchBusy(true)
    const timer = window.setTimeout(() => {
      void api<{ pages: PageMeta[] }>(`/pages?search=${encodeURIComponent(query)}`, {
        signal: controller.signal
      })
        .then((r) => {
          if (!controller.signal.aborted) setSearchResults(r.pages)
        })
        .catch((e) => {
          if (!controller.signal.aborted) message(e.message)
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchBusy(false)
        })
    }, 270)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, auth?.user?.id])
  if (!saves.current)
    saves.current = new SaveQueue<Page, Page>({
      persist: async (id, partial) =>
        (
          await api<{ page: Page }>(`/pages/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ ...partial, expectedUpdatedAt: versions.current.get(id) })
          })
        ).page,
      saved: (id, result, newer) => {
        versions.current.set(id, result.updatedAt)
        setPages((previous) =>
          previous.map((page) =>
            page.id === id
              ? {
                  ...page,
                  title: newer?.title ?? result.title,
                  parentId: newer?.parentId !== undefined ? newer.parentId : result.parentId,
                  pinned: newer?.pinned ?? result.pinned,
                  tags: newer?.tags ?? result.tags,
                  updatedAt: result.updatedAt,
                  preview: result.plainText.slice(0, 180)
                }
              : page
          )
        )
      },
      state: (id, state) => {
        if (activeId.current === id) setSaveState(state)
      },
      error: (_id, error) => message(error instanceof Error ? error.message : 'Falha ao salvar')
    })
  const flush = useCallback((id: string) => saves.current!.flush(id), [])
  const queueSave = useCallback(
    (id: string, partial: Partial<Page>) => saves.current!.enqueue(id, partial),
    []
  )
  useEffect(() => () => saves.current?.dispose(), [])
  useEffect(() => {
    const handle = (e: BeforeUnloadEvent) => {
      if (saves.current?.hasUnsaved()) {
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
    const request = ++pageRequest.current
    if (selected && !(await flush(selected))) return
    if (request !== pageRequest.current) return
    activeId.current = id
    setSelected(id)
    setCurrent(null)
    setLoadingPage(true)
    setMobileSidebar(false)
    setMobileDetails(false)
    setSaveState('saved')
    try {
      const p = await api<{ page: Page }>(`/pages/${id}`)
      if (request !== pageRequest.current) return
      versions.current.set(id, p.page.updatedAt)
      setCurrent(p.page)
      setTagText(p.page.tags.join(', '))
    } catch (e) {
      if (request !== pageRequest.current) return
      message(e instanceof Error ? e.message : 'Página não carregada')
      setSelected(null)
      activeId.current = null
    } finally {
      if (request === pageRequest.current) setLoadingPage(false)
    }
  }
  useEffect(()=>{const open=(e:Event)=>{const id=(e as CustomEvent<string>).detail;if(typeof id==='string')void openPage(id)};window.addEventListener('cat-open-note',open);return()=>window.removeEventListener('cat-open-note',open)},[selected])
  useEffect(()=>{const id=new URLSearchParams(location.search).get('note');if(auth?.user&&id&&/^[a-f0-9-]{36}$/.test(id))void openPage(id)},[auth?.user?.id])
  const goHome = async () => {
    if (!(await saves.current!.flushAll())) return
    pageRequest.current++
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
      pageRequest.current++
      activeId.current = r.page.id
      setSelected(r.page.id)
      versions.current.set(r.page.id, r.page.updatedAt)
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
        `Excluir "${current.title}"? A pagina e suas subpaginas irao para a lixeira e poderao ser restauradas.`
      )
    )
      return
    const id = current.id
    try {
      if (!(await flush(id))) return
      await api(`/pages/${id}`, {
        method: 'DELETE',
        headers: { 'If-Match': versions.current.get(id)! }
      })
      saves.current!.forget(id)
      pageRequest.current++
      activeId.current = null
      setSelected(null)
      setCurrent(null)
      await refreshList()
      message('Pagina e subpaginas enviadas a lixeira.')
    } catch (e) {
      message(e instanceof Error ? e.message : 'Falha ao excluir')
    }
  }
  const logout = async () => {
    if (!(await saves.current!.flushAll())) return
    pageRequest.current++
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
    if (backupBusy) return
    setBackupBusy(true)
    try {
      if (!(await saves.current!.flushAll())) return
      await download('/backup', `lm-study-hub-backup-${new Date().toISOString().slice(0, 10)}.json`)
    } catch (e) {
      message(e instanceof Error ? e.message : 'Falha ao exportar')
    } finally {
      setBackupBusy(false)
    }
  }
  const importBackup = async (file: File) => {
    if (
      !confirm(
        'Importar este backup e ADICIONAR as páginas atuais? Isso não apaga o conteúdo existente, mas poderá duplicar páginas.'
      )
    )
      return
    if (!(await saves.current!.flushAll())) return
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
  const user = auth.user
  const workspace = () => {
    if (showCurriculum)
      return (
        <AsyncFeature
          loader={loadCurriculum}
          label="Plano de ensino"
          onExit={() => {
            setShowCurriculum(false)
            void goHome()
          }}
        >
          {(CurriculumWorkspace) => (
            <CurriculumWorkspace
              initialItemId={curriculumInitialId}
              username={user.username}
              theme={theme}
              onTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              onSettings={() => setSettings(true)}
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
                pageRequest.current++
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
          )}
        </AsyncFeature>
      )
    if (showFullDashboard && !selected)
      return (
        <AsyncFeature loader={loadDashboard} label="Painel" onExit={() => void goHome()}>
          {(Dashboard) => (
            <Dashboard
              username={user.username}
              theme={theme}
              onTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              onSettings={() => setSettings(true)}
              onLegacy={() => void goHome()}
              onCurriculum={(id) => {
                setCurriculumInitialId(id)
                setShowCurriculum(true)
              }}
            />
          )}
        </AsyncFeature>
      )
    return (
      <AppShell>
        <PrimarySidebar
          onOpen={() => {
            setMobileDetails(false)
            setMobileSidebar(true)
          }}
          active="library"
          open={mobileSidebar}
          onClose={() => setMobileSidebar(false)}
          onLibrary={() => void goHome()}
          onCurriculum={() =>
            void (async () => {
              if (selected && !(await flush(selected))) return
              pageRequest.current++
              setShowCurriculum(true)
              setMobileSidebar(false)
            })()
          }
          onDashboard={() =>
            void (async () => {
              if (selected && !(await flush(selected))) return
              pageRequest.current++
              activeId.current = null
              setSelected(null)
              setCurrent(null)
              setShowFullDashboard(true)
              setMobileSidebar(false)
            })()
          }
          footer={
            <SidebarProfile
              username={user.username}
              actions={
                <button
                  className="icon-btn"
                  title="Configurações"
                  onClick={() => setSettings(true)}
                >
                  <Settings2 size={18} />
                </button>
              }
            />
          }
        >
          <div className="sidebar-search">
            <Search size={17} />
            <input
              data-global-search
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
            <span>MINHA BIBLIOTECA</span><button className="icon-btn sm" title="Conhecimento" onClick={()=>setIntelligence(true)}><FileText size={16}/></button>
            <button className="icon-btn sm" title="Lixeira" onClick={() => setKnowledge('trash')}>
              <Trash2 size={16} />
            </button>
            <button className="icon-btn sm" title="Nova página" onClick={() => void addPage()}>
              <Plus size={18} />
            </button>
          </div>
          <div className="tree-list" aria-busy={searchBusy}>
            {searchBusy ? (
              <p className="empty-mini" role="status">
                Buscando páginas…
              </p>
            ) : roots.length ? (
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
              <div className="empty-mini" role="status">
                {query || tagFilter
                  ? 'Nenhuma página encontrada. Tente outro termo ou remova os filtros.'
                  : 'Sua biblioteca está vazia. Use + para criar sua primeira página.'}
              </div>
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
        </PrimarySidebar>
        {mobileDetails && (
          <div className="mobile-shade details-shade" onClick={() => setMobileDetails(false)} />
        )}
        <Workspace>
          <header className="topbar">
            <div className="topbar-left">
              <button
                className="icon-btn mobile-only"
                aria-label="Abrir menu"
                aria-controls="app-sidebar"
                aria-expanded={mobileSidebar}
                onClick={() => {
                  setMobileDetails(false)
                  setMobileSidebar(true)
                }}
              >
                <Menu size={20} />
              </button>
              <LeftPanelToggle />
              <span className="breadcrumb">
                <span>Minha biblioteca</span>
                <ChevronRight size={14} />
                <strong>{current ? current.title : 'Início'}</strong>
              </span>
            </div>
            <div className="topbar-actions">
              {current && (
                <div className="save-feedback">
                  <span
                    role="status"
                    aria-live="polite"
                    className={`save-badge ${saveState}`}
                    title="Salvamento automático"
                  >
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
                  {saveState === 'error' && (
                    <button
                      type="button"
                      className="save-retry"
                      onClick={() =>
                        void (async () => {
                          if (activeId.current && (await flush(activeId.current))) setAlert('')
                        })()
                      }
                    >
                      Tentar salvar novamente
                    </button>
                  )}
                </div>
              )}
              <CatChatToggle />
              <AssistantPanelToggle />
              <button
                className="icon-btn"
                title="Trocar tema"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              >
                {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
              </button>
              {current && (
                <NoteDetailsToggle
                  active={showRight}
                  mobileOpen={mobileDetails}
                  onOpen={() => {
                    setMobileSidebar(false)
                    setShowRight(true)
                  }}
                  onToggle={() => {
                    if (window.matchMedia('(max-width: 840px)').matches) {
                      setMobileSidebar(false)
                      setMobileDetails((v) => !v)
                      setShowRight(true)
                    } else setShowRight((v) => !v)
                  }}
                >
                  <MoreHorizontal size={21} />
                </NoteDetailsToggle>
              )}
              <button className="icon-btn" title="Configurações" onClick={() => setSettings(true)}>
                <Settings2 size={19} />
              </button>
            </div>
          </header>
          {!selected ? (
            <main id="main-content" tabIndex={-1} className="dashboard-main">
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
                  Cat Hub · Sua base de conhecimento, suas regras.
                </footer>
              </div>
            </main>
          ) : (
            <div className="editor-layout">
              <main id="main-content" tabIndex={-1} className="note-main" aria-busy={loadingPage}>
                {loadingPage || !current ? (
                  <LoadingState label="Abrindo nota…" />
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
                      key={`${current.id}:${editorGeneration}`}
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
                <DetailsPanel open={mobileDetails} onClose={() => setMobileDetails(false)}>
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
                    <label htmlFor="note-parent">LOCALIZAÇÃO</label>
                    <select
                      id="note-parent"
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
                    <label htmlFor="note-tags">ETIQUETAS</label>
                    <textarea
                      id="note-tags"
                      aria-describedby="note-tags-help"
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
                    <small id="note-tags-help">Separe por vírgulas. Até 16 etiquetas.</small>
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
                      onClick={() =>
                        void (async () => {
                          if (!(await flush(current.id))) return
                          await download(
                            `/pages/${current.id}/markdown`,
                            `${current.title.replace(/\W+/g, '-')}.md`
                          ).catch((e) => message(e.message))
                        })()
                      }
                    >
                      <Download size={17} /> Baixar Markdown
                    </button>
                  </div>
                  <div className="right-section delete-area">
                    <button
                      className="option-line"
                      onClick={() => {
                        void (async () => {
                          if (current && (await flush(current.id))) setKnowledge('history')
                        })()
                      }}
                    >
                      Histórico da página
                    </button>
                    <button className="option-line danger" onClick={() => void removePage()}>
                      <Trash2 size={17} /> Excluir página
                    </button>
                  </div>
                  <div className="right-bottom">
                    <Cloud size={16} /> Armazenada no seu servidor
                  </div>
                </DetailsPanel>
              )}
            </div>
          )}
        </Workspace>
      </AppShell>
    )
  }
  return (
    <WorkspaceLayout>
      <AIProvider key={user.id} onOpenSettings={() => setSettings(true)}>
        <ChatProvider
          onEnterExpanded={() => {
            setMobileSidebar(false)
            setMobileDetails(false)
            void saves.current?.flushAll()
          }}
          onOpenSettings={() => {
            setChatSettingsOpen(true)
            setSettings(true)
          }}
        >
          <HubCenter
            renderStudy={workspace}
            username={user.username}
            theme={theme}
            onTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            onSettings={() => setSettings(true)}
            onLibrary={() => {
              setShowCurriculum(false)
              setShowFullDashboard(false)
              void goHome()
            }}
            onCurriculum={() => {
              void (async () => {
                if (selected && !(await flush(selected))) return
                pageRequest.current++
                setShowFullDashboard(false)
                setShowCurriculum(true)
              })()
            }}
            onDashboard={() => {
              void (async () => {
                if (selected && !(await flush(selected))) return
                pageRequest.current++
                activeId.current = null
                setSelected(null)
                setCurrent(null)
                setShowCurriculum(false)
                setShowFullDashboard(true)
              })()
            }}
          />
          {alert && !settings && (
            <div role="status" className="toast">
              <AlertCircle size={19} />
              <span>{alert}</span>
              <button aria-label="Fechar aviso" onClick={() => setAlert('')}>
                <X size={15} />
              </button>
            </div>
          )}
          {intelligence && <AsyncFeature loader={loadKnowledge} label="Conhecimento">{(KnowledgeWorkspace)=><KnowledgeWorkspace initialDocumentId={new URLSearchParams(location.search).get('document')||undefined} onClose={()=>setIntelligence(false)}/>}</AsyncFeature>}
          {knowledge && (
            <KnowledgeDialog
              page={knowledge === 'history' ? current : null}
              onClose={() => setKnowledge(null)}
              onChanged={async () => {
                await refreshList()
                if (current) {
                  const r = await api<{ page: Page }>(`/pages/${current.id}`)
                  versions.current.set(r.page.id, r.page.updatedAt)
                  setCurrent(r.page)
                  setTagText(r.page.tags.join(', '))
                  setEditorGeneration((v) => v + 1)
                }
              }}
            />
          )}
          {settings && (
            <Dialog
              className="settings-modal"
              labelledBy="settings-title"
              busy={restoreBusy}
              onClose={() => setSettings(false)}
            >
              <div className="modal-heading">
                <span className="modal-icon">
                  <Settings2 size={21} />
                </span>
                <div>
                  <h2 id="settings-title">Configurações e dados</h2>
                  <p>Sua biblioteca, sempre sob seu controle.</p>
                </div>
                <button
                  className="icon-btn"
                  aria-label="Fechar configurações"
                  disabled={restoreBusy}
                  onClick={() => setSettings(false)}
                >
                  <X size={19} />
                </button>
              </div>
              <section className="settings-block">
                <h3>Inteligência artificial</h3>
                <AsyncFeature loader={loadAISettings} label="Preferências do CatStudy AI">
                  {(AISettingsSection) => <AISettingsSection />}
                </AsyncFeature>
                <AsyncFeature loader={loadChatSettings} label="Provedor do Cat Chat">
                  {(ChatSettingsSection) => <ChatSettingsSection section="provider" />}
                </AsyncFeature>
              </section>
              <section className="settings-block">
                <h3>Cat Chat</h3>
                <div className="settings-ai-actions">
                  <button
                    type="button"
                    className="btn secondary"
                    aria-expanded={chatSettingsOpen}
                    onClick={() => setChatSettingsOpen((v) => !v)}
                  >
                    {chatSettingsOpen
                      ? 'Ocultar configuração do Cat Chat'
                      : 'Configurar Cat Chat / IA'}
                  </button>
                </div>
                {chatSettingsOpen && (
                  <AsyncFeature loader={loadChatSettings} label="Configuração do Cat Chat">
                    {(ChatSettingsSection) => <ChatSettingsSection />}
                  </AsyncFeature>
                )}
              </section>
              <section className="settings-block">
                {alert && (
                  <p role="status" className="settings-feedback">
                    {alert}
                  </p>
                )}
                <h3>
                  <Download size={18} /> Backup do Cat Study (V6)
                </h3>
                <p>
                  Exporte suas páginas, currículo, vínculos e imagens em um arquivo JSON. As
                  conversas usam o backup separado do Cat Chat. Para mais de 40 MB de imagens, copie
                  também o diretório <code>data/</code> no servidor.
                </p>
                <button
                  className="btn secondary"
                  disabled={backupBusy}
                  onClick={() => void backup()}
                >
                  <Download size={17} /> {backupBusy ? 'Preparando backup…' : 'Exportar backup'}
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
                    aria-pressed={theme === 'dark'}
                    onClick={() => setTheme('dark')}
                  >
                    <Moon size={16} /> Escuro
                  </button>
                  <button
                    className={`btn ${theme === 'light' ? 'primary' : 'secondary'}`}
                    aria-pressed={theme === 'light'}
                    onClick={() => setTheme('light')}
                  >
                    <Sun size={16} /> Claro
                  </button>
                </div>
              </section>
              <div className="modal-bottom">
                <span>
                  {auth.mode === 'PERSONAL_LOCAL' ? 'Modo pessoal local · ' : 'Conectado como '}
                  <strong>{user.username}</strong>
                </span>
                {auth.mode !== 'PERSONAL_LOCAL' && (
                  <button className="btn quiet" onClick={() => void logout()}>
                    <LogOut size={16} /> Sair
                  </button>
                )}
              </div>
            </Dialog>
          )}
        </ChatProvider>
      </AIProvider>
    </WorkspaceLayout>
  )
}
