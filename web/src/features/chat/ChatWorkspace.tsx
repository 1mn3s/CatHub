import { ResponsiveActions } from '../../components/ActionMenu'
import { CloudProviderInlineSettings, GeminiSettings } from '../ai/GeminiSettings'
import { useEffect, useRef, useState } from 'react'
import { useChatAutoScroll } from '../ai/useChatAutoScroll'
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  Bot,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileCode2,
  FileJson,
  FilePlus2,
  FileText,
  Globe,
  GraduationCap,
  HardDrive,
  ImagePlus,
  LoaderCircle,
  Menu,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Paperclip,
  PlugZap,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanText,
  Search,
  Send,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Trash2,
  X
} from 'lucide-react'
import { download } from '../../api'
import type { PageMeta } from '../../types'
import { AppSidebar, HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { LearningIndicator } from '../learning/LearningContext'
import { Dialog } from '../../components/Dialog'
import { describeActiveProvider, isActiveAIMode, useAI } from '../ai/AIContext'
import type { ArchiveFilter, ModelProfile, Settings } from '../ai/AIContext'
import { MarkdownMessage } from '../ai/MarkdownMessage'
import { ModelManagerLauncher } from '../ai/ModelManagerLauncher'
import { ChatSourcePicker } from './ChatSourcePicker'
import { NotebookPanel } from './NotebookPanel'
import { NotebookAnalysisControls, NotebookStudyActions } from './NotebookStudyTools'
import '../ai/ai.css'
import './chat.css'

type AsideTab = 'conversations' | 'notebooks' | 'models' | 'settings'

type Props = {
  theme: 'dark' | 'light'
  pages: PageMeta[]
  onTheme: () => void
  onSettings: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onFlashcards?: () => void
  onGraph?: () => void
  onOpenNote: (id: string) => void
}

const offSettings: Settings = {
  mode: 'OFF',
  endpoint: '',
  model: '',
  consent: false,
  historyEnabled: false
}

function defaultProfile(model: string): ModelProfile {
  return {
    model,
    promptMode: 'standard',
    keepAlive: '5m',
    systemPrompt: '',
    temperature: 0.55,
    topP: 0.9,
    repeatPenalty: 1.15,
    numCtx: 4096,
    numPredict: 2048,
    think: false
  }
}

const chatPresets = [
  { id: 'code', label: 'Preciso / Código', temperature: 0.25, topP: 0.85, repeatPenalty: 1.15 },
  { id: 'balanced', label: 'Equilibrado', temperature: 0.55, topP: 0.9, repeatPenalty: 1.15 },
  { id: 'creative', label: 'Criativo', temperature: 0.85, topP: 0.95, repeatPenalty: 1.1 }
]

const isTinyLocalModel = (model: string) => /(^|[:_-])(0\.\d+|1(\.0)?)b\b/i.test(model)

function deriveNoteTitle(markdown: string, fallback: string) {
  const firstHeading = markdown.match(/^#{1,3}\s+(.+)$/m)?.[1]?.trim()
  if (firstHeading) return firstHeading.slice(0, 80)
  const firstLine = markdown
    .split('\n')
    .map((line) => line.replace(/[*_`>#-]/g, '').trim())
    .find(Boolean)
  return (firstLine || fallback || 'Nota do Chat de IA').slice(0, 80)
}

function formatRelativeDate(iso: string) {
  try {
    const date = new Date(iso)
    const diffMs = Date.now() - date.getTime()
    const mins = Math.floor(diffMs / 60000)
    if (mins < 1) return 'agora'
    if (mins < 60) return `${mins} min`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs}h`
    return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  } catch {
    return ''
  }
}

const starterPrompts = [
  {
    id: 'code',
    title: 'Escrever ou revisar código',
    subtitle: 'Criar ou depurar',
    prompt: 'Me ajude a escrever um código em '
  },
  {
    id: 'general',
    title: 'Tirar uma dúvida',
    subtitle: 'Explicação objetiva',
    prompt: 'Explique '
  },
  {
    id: 'file',
    title: 'Analisar arquivo',
    subtitle: 'Código, JSON, CSV ou texto',
    prompt: ''
  },
  {
    id: 'notes',
    title: 'Consultar minhas notas',
    subtitle: 'Buscar na biblioteca',
    prompt: 'Nas minhas notas, encontre '
  }
]

export function ChatWorkspace({
  theme,
  pages,
  onTheme,
  onSettings,
  onLibrary,
  onCurriculum,
  onDashboard,
  onFlashcards,
  onGraph,
  onOpenNote
}: Props) {
  const ai = useAI()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [asideTab, setAsideTab] = useState<AsideTab>('conversations')
  const [working, setWorking] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [headerRenaming, setHeaderRenaming] = useState(false)
  const [headerTitle, setHeaderTitle] = useState('')
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false)
  const [profileDialogOpen, setProfileDialogOpen] = useState(false)
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null)
  const [draft, setDraft] = useState<Settings>(offSettings)
  const [profileDraft, setProfileDraft] = useState<ModelProfile>(defaultProfile(''))
  const [fileDragOver, setFileDragOver] = useState(false)

  const menuRef = useRef<HTMLDetailsElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)

  const active = ai.activeConversation
  const enabled = isActiveAIMode(ai.info?.settings.mode) && !!ai.info?.settings.consent
  const activeProvider = describeActiveProvider(ai.info)
  const currentModel = ai.info?.settings.model || ''
  const readyToChat = enabled && !!currentModel && !ai.busy && !working
  const availableModels = [
    ...new Set([...(currentModel ? [currentModel] : []), ...ai.installedModels])
  ]

  useEffect(() => {
    if (!ai.info) return
    setDraft(ai.info.settings)
  }, [ai.info])

  useEffect(() => {
    if (!currentModel) return
    setProfileDraft({ ...defaultProfile(currentModel), ...(ai.profile || {}) })
  }, [ai.profile, currentModel])

  useEffect(() => {
    if (active) {
      setHeaderTitle(active.title)
      setHeaderRenaming(false)
    } else {
      setHeaderTitle('')
      setHeaderRenaming(false)
    }
  }, [active?.id, active?.title])

  useChatAutoScroll(viewportRef, ai.messages.length, ai.answer, ai.busy)

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [ai.prompt])

  async function work(task: () => Promise<unknown>) {
    setWorking(true)
    ai.setError('')
    try {
      await task()
    } catch (err) {
      ai.setError(err instanceof Error ? err.message : 'Falha ao concluir a operação.')
    } finally {
      setWorking(false)
    }
  }

  const closeMenu = () => {
    if (menuRef.current) menuRef.current.open = false
  }

  const submitPrompt = () => {
    if (
      !readyToChat ||
      (!ai.prompt.trim() && !ai.attachedFiles.length && !ai.attachedImages.length)
    )
      return
    void ai.generate(ai.prompt, 'português')
  }

  const handleCopy = (content: string, index: number) => {
    void navigator.clipboard?.writeText(content).then(() => {
      setCopiedIndex(index)
      window.setTimeout(() => {
        setCopiedIndex((curr) => (curr === index ? null : curr))
      }, 1600)
    })
  }

  const connectionLabel = !ai.info
    ? 'Carregando…'
    : !enabled
      ? 'OFF · IA desligada'
      : ai.connectionState === 'checking'
        ? 'Verificando servidor…'
        : ai.connectionState === 'connected'
          ? activeProvider.isCloud
            ? `Conectado · ${activeProvider.label}`
            : 'Conectado localmente'
          : ai.connectionState === 'error'
            ? 'Provedor indisponível'
            : activeProvider.isCloud
              ? `Pronto · ${activeProvider.label}`
              : 'Pronto (local)'

  return (
    <div className="app-shell chat-ws-shell">
      <AppSidebar
        active="chat"
        open={sidebarOpen}
        onOpen={() => setSidebarOpen(true)}
        onClose={() => setSidebarOpen(false)}
        onLibrary={onLibrary}
        onCurriculum={onCurriculum}
        onDashboard={onDashboard}
        onChat={() => {}}
        onFlashcards={onFlashcards}
        onGraph={onGraph}
      >
        <div className="chat-aside-tabs" role="tablist" aria-label="Seções do chat">
          {(
            [
              ['conversations', 'Conversas'],
              ['notebooks', 'Cadernos'],
              ['models', 'Modelos'],
              ['settings', 'Configurações']
            ] as [AsideTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={asideTab === id}
              className={`chat-aside-tab ${asideTab === id ? 'is-active' : ''}`}
              onClick={() => setAsideTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {asideTab === 'notebooks' && <NotebookPanel pages={pages} />}
        {asideTab === 'conversations' && (
          <div className="chat-aside-body">
            <div className="chat-aside-top">
              <button
                type="button"
                className="btn primary chat-new-btn"
                disabled={ai.busy || working}
                onClick={() => {
                  ai.newConversation()
                  setSidebarOpen(false)
                  textareaRef.current?.focus()
                }}
              >
                <Plus size={16} /> Nova conversa
              </button>

              <div className="sidebar-search chat-search-box">
                <Search size={15} aria-hidden="true" />
                <input
                  data-global-search
                  aria-label="Buscar conversas"
                  placeholder="Buscar conversas…"
                  value={ai.searchQuery}
                  onChange={(e) => ai.setSearchQuery(e.target.value)}
                />
                {ai.searchQuery && (
                  <button
                    type="button"
                    aria-label="Limpar busca"
                    onClick={() => ai.setSearchQuery('')}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <div className="chat-filter-pills" role="group" aria-label="Filtrar conversas">
                {(
                  [
                    ['false', 'Ativas'],
                    ['true', 'Arquivadas'],
                    ['all', 'Todas']
                  ] as [ArchiveFilter, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`chat-filter-pill ${ai.archiveFilter === value ? 'is-active' : ''}`}
                    onClick={() => ai.setArchiveFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="tree-list chat-conv-list">
              {!ai.conversations.length ? (
                <p className="empty-mini">
                  {ai.searchQuery
                    ? 'Nenhuma conversa encontrada.'
                    : ai.archiveFilter === 'true'
                      ? 'Nenhuma conversa arquivada.'
                      : 'Inicie sua primeira conversa.'}
                </p>
              ) : (
                ai.conversations.map((conv) => {
                  const selected = conv.id === ai.activeConversationId
                  const editing = editingId === conv.id
                  return (
                    <div key={conv.id} className={`chat-conv-item ${selected ? 'selected' : ''}`}>
                      {editing ? (
                        <form
                          className="chat-conv-rename"
                          onSubmit={(e) => {
                            e.preventDefault()
                            void work(async () => {
                              await ai.renameConversation(conv.id, editingTitle)
                              setEditingId(null)
                            })
                          }}
                        >
                          <input
                            aria-label="Novo título da conversa"
                            value={editingTitle}
                            maxLength={120}
                            autoFocus
                            onChange={(e) => setEditingTitle(e.target.value)}
                          />
                          <button type="submit" className="icon-btn sm" aria-label="Salvar título">
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn sm"
                            aria-label="Cancelar"
                            onClick={() => setEditingId(null)}
                          >
                            <X size={14} />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="chat-conv-select"
                            onClick={() => {
                              void work(() => ai.selectConversation(conv.id))
                              setSidebarOpen(false)
                            }}
                          >
                            <MessageSquare size={15} aria-hidden="true" />
                            <span className="chat-conv-text">
                              <span className="chat-conv-title">{conv.title}</span>
                              <small>
                                {conv.messageCount} msg · {formatRelativeDate(conv.updatedAt)}
                              </small>
                            </span>
                          </button>
                          <div className="chat-conv-actions">
                            <button
                              type="button"
                              className="icon-btn sm"
                              title="Renomear"
                              aria-label={`Renomear ${conv.title}`}
                              disabled={ai.busy || working}
                              onClick={() => {
                                setEditingId(conv.id)
                                setEditingTitle(conv.title)
                              }}
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn sm"
                              title={conv.archived ? 'Desarquivar' : 'Arquivar'}
                              aria-label={`${conv.archived ? 'Desarquivar' : 'Arquivar'} ${conv.title}`}
                              disabled={ai.busy || working}
                              onClick={() =>
                                void work(() => ai.archiveConversation(conv.id, !conv.archived))
                              }
                            >
                              {conv.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
                            </button>
                            <button
                              type="button"
                              className="icon-btn sm"
                              title="Excluir"
                              aria-label={`Excluir ${conv.title}`}
                              disabled={ai.busy || working}
                              onClick={() => {
                                if (window.confirm(`Excluir a conversa "${conv.title}"?`)) {
                                  void work(() => ai.deleteConversation(conv.id))
                                }
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )}

        {asideTab === 'models' && (
          <div className="chat-aside-body chat-aside-padded">
            <div className={`chat-status-card ${enabled ? 'is-local' : ''}`}>
              <div className="chat-status-line">
                <span className="chat-status-dot" />
                <strong>{connectionLabel}</strong>
              </div>
              <small>{ai.info?.settings.endpoint || 'Sem endpoint ativo'}</small>
            </div>

            {!enabled ? (
              <button
                type="button"
                className="btn primary"
                disabled={working || !ai.info?.endpoints.length}
                onClick={() => void work(() => ai.quickConnectLocal())}
              >
                <PlugZap size={16} /> Conectar Ollama local
              </button>
            ) : (
              <button
                type="button"
                className="btn secondary"
                disabled={working || ai.busy}
                onClick={() => void work(() => ai.probeModels())}
              >
                <RefreshCw size={15} /> Atualizar modelos locais
              </button>
            )}

            <div className="chat-aside-section">
              <span className="chat-aside-label">Modelos instalados</span>
              {!availableModels.length ? (
                <p className="empty-mini">
                  {enabled ? 'Nenhum modelo encontrado.' : 'Conecte um servidor local.'}
                </p>
              ) : (
                <ul className="chat-model-list">
                  {availableModels.map((name) => {
                    const isCurrent = name === currentModel
                    return (
                      <li key={name}>
                        <button
                          type="button"
                          className={`chat-model-btn ${isCurrent ? 'is-active' : ''}`}
                          disabled={ai.busy || working}
                          onClick={() => void work(() => ai.switchModel(name))}
                        >
                          <HardDrive size={14} aria-hidden="true" />
                          <span>{name}</span>
                          {isCurrent && <Check size={14} aria-hidden="true" />}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            <ModelManagerLauncher />
            {ai.onOpenAIAdmin && (
              <button
                type="button"
                className="btn secondary"
                onClick={() => ai.onOpenAIAdmin?.('models')}
              >
                <Settings2 size={15} /> Central de IA Local
              </button>
            )}
          </div>
        )}

        {asideTab === 'settings' && (
          <div className="chat-aside-body chat-aside-padded">
            <form
              className="chat-aside-form"
              onSubmit={(e) => {
                e.preventDefault()
                void work(() => ai.save(draft))
              }}
            >
              <label>
                Modo de IA
                <select
                  aria-label="Modo de IA"
                  value={draft.mode}
                  disabled={working || !ai.info}
                  onChange={(e) => {
                    const nextMode = e.target.value as Settings['mode']
                    const firstCloud = ai.info?.cloudProviders?.find((p) => p.mode === 'CLOUD')
                    setDraft({
                      ...draft,
                      mode: nextMode,
                      endpoint:
                        nextMode === 'LOCAL_SERVER'
                          ? ai.info?.endpoints[0] || ''
                          : nextMode === 'CLOUD'
                            ? firstCloud?.endpoint || ''
                            : '',
                      consent: false,
                      model: nextMode === 'CLOUD' ? firstCloud?.defaultModel || '' : ''
                    })
                  }}
                >
                  <option value="OFF">Desligada</option>
                  <option value="GEMINI">Google Gemini (nuvem)</option>
                  <option value="CLOUD">Outras IAs em nuvem (OpenAI, Groq, OpenRouter, DeepSeek)</option>
                  <option value="LOCAL_SERVER">Servidor local (Ollama / LM Studio / llama.cpp)</option>
                </select>
              </label>

              {draft.mode === 'GEMINI' && <GeminiSettings value={draft} onChange={setDraft} />}
              {draft.mode === 'CLOUD' && (
                <CloudProviderInlineSettings value={draft} onChange={setDraft} />
              )}
              {draft.mode === 'LOCAL_SERVER' && (
                <>
                  <label>
                    Endpoint local aprovado
                    <select
                      aria-label="Endpoint local aprovado"
                      value={draft.endpoint}
                      onChange={(e) => setDraft({ ...draft, endpoint: e.target.value, model: '' })}
                    >
                      <option value="">Selecione</option>
                      {ai.info?.endpoints.map((ep) => (
                        <option key={ep} value={ep}>
                          {ep}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="ai-check">
                    <input
                      type="checkbox"
                      checked={draft.consent}
                      onChange={(e) => setDraft({ ...draft, consent: e.target.checked })}
                    />
                    Autorizo o envio ao servidor local escolhido.
                  </label>
                  <label className="ai-check">
                    <input
                      type="checkbox"
                      checked={draft.historyEnabled}
                      onChange={(e) => setDraft({ ...draft, historyEnabled: e.target.checked })}
                    />
                    Salvar no histórico de IA.
                  </label>
                </>
              )}

              <button
                type="submit"
                className="btn secondary"
                disabled={
                  working ||
                  !ai.info ||
                  (draft.mode === 'LOCAL_SERVER' && (!draft.consent || !draft.endpoint)) ||
                  (draft.mode === 'GEMINI' && !draft.consent) ||
                  (draft.mode === 'CLOUD' && (!draft.consent || !draft.endpoint))
                }
              >
                Salvar conexão
              </button>
            </form>

            <div className="chat-aside-divider" />

            <div className="chat-aside-data-links">
              <button
                type="button"
                disabled={working || ai.busy}
                onClick={() => void work(() => download('/ai/export', 'catstudy-ai.json'))}
              >
                <Download size={14} /> Exportar dados de IA
              </button>
              <button
                type="button"
                className="is-danger"
                disabled={working}
                onClick={() => {
                  if (
                    window.confirm(
                      'Excluir conversas, perfis e preferências de IA?'
                    )
                  ) {
                    void work(() => ai.erase())
                  }
                }}
              >
                <Trash2 size={14} /> Limpar todos os dados de IA
              </button>
            </div>
          </div>
        )}
      </AppSidebar>

      <div className="workspace chat-ws-workspace">
        <header className="topbar chat-ws-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn mobile-only"
              aria-label="Abrir menu"
              aria-controls="app-sidebar"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={22} />
            </button>
            <HeaderNav
              active="chat"
              onLibrary={onLibrary}
              onCurriculum={onCurriculum}
              onDashboard={onDashboard}
              onChat={() => {}}
              onFlashcards={onFlashcards}
              onGraph={onGraph}
            />

            <div className="chat-ws-title-area">
              {headerRenaming && active ? (
                <form
                  className="chat-ws-title-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void work(async () => {
                      await ai.renameConversation(active.id, headerTitle)
                      setHeaderRenaming(false)
                    })
                  }}
                >
                  <input
                    aria-label="Editar título da conversa"
                    value={headerTitle}
                    maxLength={120}
                    autoFocus
                    onChange={(e) => setHeaderTitle(e.target.value)}
                  />
                  <button type="submit" className="icon-btn sm" aria-label="Confirmar título">
                    <Check size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn sm"
                    aria-label="Cancelar edição"
                    onClick={() => setHeaderRenaming(false)}
                  >
                    <X size={15} />
                  </button>
                </form>
              ) : (
                <>
                  <h1 className="chat-ws-heading">{active?.title || 'Chat de IA'}</h1>
                  {active && (
                    <details ref={menuRef} className="chat-ws-menu">
                      <summary className="icon-btn sm" aria-label="Ações da conversa">
                        <MoreHorizontal size={17} />
                      </summary>
                      <div className="chat-ws-dropdown" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            closeMenu()
                            setHeaderTitle(active.title)
                            setHeaderRenaming(true)
                          }}
                        >
                          <Edit3 size={14} /> Renomear
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            closeMenu()
                            void work(() => ai.archiveConversation(active.id, !active.archived))
                          }}
                        >
                          {active.archived ? (
                            <>
                              <ArchiveRestore size={14} /> Desarquivar
                            </>
                          ) : (
                            <>
                              <Archive size={14} /> Arquivar
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            closeMenu()
                            void work(() => ai.exportConversation(active.id, 'markdown'))
                          }}
                        >
                          <FileCode2 size={14} /> Exportar Markdown
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            closeMenu()
                            void work(() => ai.exportConversation(active.id, 'json'))
                          }}
                        >
                          <FileJson size={14} /> Exportar JSON
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="is-danger"
                          onClick={() => {
                            closeMenu()
                            if (window.confirm(`Excluir a conversa "${active.title}"?`)) {
                              void work(() => ai.deleteConversation(active.id))
                            }
                          }}
                        >
                          <Trash2 size={14} /> Excluir conversa
                        </button>
                      </div>
                    </details>
                  )}
                </>
              )}
            </div>
          </div>

          <ResponsiveActions>
            <LearningIndicator allowQuickStart />
            {enabled && (
              <div className="chat-ws-model-pill">
                <select
                  aria-label="Modelo ativo do chat"
                  value={currentModel}
                  disabled={ai.busy || working}
                  onChange={(e) => {
                    if (e.target.value) void work(() => ai.switchModel(e.target.value))
                  }}
                >
                  {!currentModel && <option value="">Selecionar modelo…</option>}
                  {availableModels.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Parâmetros do modelo"
                  aria-label="Parâmetros do modelo"
                  disabled={!currentModel}
                  onClick={() => setProfileDialogOpen(true)}
                >
                  <SlidersHorizontal size={15} />
                </button>
              </div>
            )}

            <button
              type="button"
              className={`icon-btn header-icon-btn chat-sources-topbtn ${ai.attachedPages.length ? 'active-action' : ''}`}
              title={`Anexar notas da Biblioteca (${ai.attachedPages.length}/5)`}
              aria-label="Fontes da Biblioteca"
              onClick={() => setSourcePickerOpen(true)}
            >
              <BookOpen size={20} />
              {ai.attachedPages.length > 0 && (
                <span className="chat-badge-count">{ai.attachedPages.length}</span>
              )}
            </button>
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
            <button
              type="button"
              className="icon-btn header-icon-btn"
              title="Administrar IA local"
              aria-label="Administrar IA local"
              onClick={() => (ai.onOpenAIAdmin ? ai.onOpenAIAdmin('models') : onSettings())}
            >
              <Settings2 size={21} />
            </button>
          </ResponsiveActions>
        </header>

        <main id="main-content" className="chat-ws-main">
          <div className="notebook-banner">
            <span>{ai.notebookId ? 'Caderno ativo · respostas baseadas nas fontes selecionadas' : 'Analise vários documentos em um caderno persistente'}</span>
            <button className="btn" disabled={ai.busy} onClick={() => { setAsideTab('notebooks'); setSidebarOpen(true) }}><BookOpen size={14} /> {ai.notebookId ? 'Gerenciar fontes' : 'Abrir cadernos'}</button>
          </div>
          <NotebookAnalysisControls />
          <div ref={viewportRef} className="chat-ws-viewport">
            <div className="chat-ws-stream">
              {!ai.messages.length && !ai.answer ? (
                <div className="chat-ws-welcome">
                  <div className="chat-ws-welcome-icon is-brand-logo" aria-hidden="true">
                    <img src="/logo.png" width={54} height={54} alt="" decoding="async" />
                  </div>
                  <h2 aria-label="CatHub Chat · IA Local">CatHub Chat</h2>
                  {!enabled ? (
                    <>
                        <p>Um espaço para pensar junto, tirar dúvidas e consultar suas notas. Escolha um modelo para começar.</p>
                      <div className="chat-ws-welcome-cta">
                        <button
                          type="button"
                          className="btn primary"
                          disabled={working || !ai.info?.endpoints.length}
                          onClick={() => void work(() => ai.quickConnectLocal())}
                        >
                          {working ? <LoaderCircle size={16} /> : <PlugZap size={16} />}
                          Conectar Ollama local
                        </button>
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => {
                            setAsideTab('models')
                            setSidebarOpen(true)
                          }}
                        >
                          Modelos
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      {currentModel && (
                        <span className="chat-welcome-model-tag">{currentModel}</span>
                      )}
                      {isTinyLocalModel(currentModel) && (
                        <div className="ai-tiny-tip">
                          <span>
                            <strong>{currentModel}</strong> é compacto. Para maior precisão, use{' '}
                            <strong>qwen3:8b</strong> ou <strong>qwen3:4b</strong>.
                          </span>
                        </div>
                      )}
                      <div className="chat-ws-starters">
                        {starterPrompts.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="chat-starter-card"
                            onClick={() => {
                              if (item.id === 'file') {
                                if (ai.notebookId) { setAsideTab('notebooks'); setSidebarOpen(true); return }
                                fileInputRef.current?.click()
                                return
                              }
                              if (item.id === 'notes') ai.setUseLibraryRag(true)
                              ai.setPrompt(item.prompt)
                              textareaRef.current?.focus()
                            }}
                          >
                            <strong>{item.title}</strong>
                            <span>{item.subtitle}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="chat-ws-thread" aria-label="Mensagens da conversa">
                  {ai.messages.map((message, index) => {
                    const isAssistant = message.role === 'assistant'
                    const isLastAssistant = isAssistant && index === ai.messages.length - 1
                    return (
                      <article
                        key={message.id || index}
                        className={`chat-turn ${isAssistant ? 'is-assistant' : 'is-user'}`}
                      >
                        {isAssistant ? (
                          <div className="chat-assistant-row">
                            <div className="chat-avatar" aria-hidden="true">
                              <Bot size={18} />
                            </div>
                            <div className="chat-assistant-body">
                              <div className="chat-turn-meta">
                                <strong>{message.model || currentModel || 'CatHub AI'}</strong>
                              </div>
                              <MarkdownMessage content={message.content} />
                              {message.sources && message.sources.length > 0 && (
                                <div className="ai-sources" aria-label="Fontes usadas">
                                  <span className="ai-sources-label">Fontes:</span>
                                  {message.sources.map((src) =>
                                    src.url && (src.origin === 'web' || src.url.startsWith('/api/')) ? (
                                      <a
                                        key={src.id}
                                        href={src.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="ai-source-chip is-web"
                                        title={src.snippet || src.url}
                                      >
                                        {src.origin === 'web' ? <Globe size={12} aria-hidden="true" /> : <FileText size={12} aria-hidden="true" />}
                                        <span>{src.title}</span>
                                        {src.web && (
                                          <span className={`ai-source-badge ${src.web.readStatus === 'page' ? 'is-page' : 'is-snippet'}`}>
                                            {src.web.readStatus === 'page' ? 'trechos lidos' : 'só busca'}
                                          </span>
                                        )}
                                        <ExternalLink size={10} aria-hidden="true" />
                                      </a>
                                    ) : (
                                      <button
                                        key={src.id}
                                        type="button"
                                        className="ai-source-chip"
                                        title={src.snippet || src.excerpt || src.title}
                                        onClick={() => onOpenNote(src.pageId || src.id)}
                                      >
                                        <FileText size={12} aria-hidden="true" />
                                        <span>{src.title}</span>
                                      </button>
                                    )
                                  )}
                                  {message.sources.filter(src => src.retrieval).map(src => (
                                    <a key={`occurrences-${src.id}`} className="ai-source-chip"
                                      href={`/api/ai/sources/${encodeURIComponent(src.id)}/occurrences?query=${encodeURIComponent(src.retrieval!.query)}`}
                                      target="_blank" rel="noopener noreferrer"
                                      title={`Busca em ${src.retrieval!.searchedCharacters.toLocaleString('pt-BR')} caracteres; ${src.retrieval!.includedPassages} de ${src.retrieval!.totalPassages} trechos enviados à IA. ${src.retrieval!.pageNumbersAvailable ? 'Páginas registradas no texto.' : 'Sem páginas registradas; localização por linha.'}`}>
                                      Ver ocorrências ({src.retrieval!.occurrences})
                                    </a>
                                  ))}
                                  {(() => {
                                    const readWeb = message.sources.filter(src => src.origin === 'web' && src.web?.readStatus === 'page' && src.snippet)
                                    if (!readWeb.length) return null
                                    return (
                                      <details className="ai-web-evidence">
                                        <summary>Ver trechos lidos ({readWeb.length})</summary>
                                        <div className="ai-web-evidence-list">
                                          {readWeb.map(src => (
                                            <article key={`ev-${src.id}`} className="ai-web-evidence-item">
                                              <a href={src.url} target="_blank" rel="noopener noreferrer"><strong>{src.title}</strong></a>
                                              <pre>{src.snippet}</pre>
                                            </article>
                                          ))}
                                        </div>
                                      </details>
                                    )
                                  })()}
                                </div>
                              )}
                              <div className="chat-turn-actions">
                                <button
                                  type="button"
                                  onClick={() => handleCopy(message.content, index)}
                                >
                                  {copiedIndex === index ? <Check size={13} /> : <Copy size={13} />}
                                  {copiedIndex === index ? 'Copiado' : 'Copiar'}
                                </button>
                                {isLastAssistant && !ai.busy && (
                                  <button
                                    type="button"
                                    disabled={working}
                                    onClick={() => void ai.regenerateLast()}
                                  >
                                    <RotateCcw size={13} /> Regenerar
                                  </button>
                                )}
                                {ai.onCreateNote && (
                                  <button
                                    type="button"
                                    disabled={working}
                                    onClick={() => {
                                      const title = deriveNoteTitle(
                                        message.content,
                                        active?.title || 'Nota da IA'
                                      )
                                      void work(() => ai.onCreateNote!(title, message.content))
                                    }}
                                  >
                                    <FilePlus2 size={13} /> Salvar como nota
                                  </button>
                                )}
                                {(ai.notebookId || message.sources?.some(source => source.citations?.length)) && <NotebookStudyActions content={message.content} messageIndex={index} topic={ai.messages.slice(0, index).filter(item => item.role === 'user').at(-1)?.content || active?.title || 'as fontes do caderno'} />}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="chat-user-bubble">
                            {message.attachments && message.attachments.length > 0 && (
                              <div className="chat-user-files">
                                {message.attachments.map((name) => (
                                  <span key={name} className="chat-user-file-tag">
                                    <FileCode2 size={12} aria-hidden="true" />
                                    {name}
                                  </span>
                                ))}
                              </div>
                            )}
                            <p>{message.content}</p>
                          </div>
                        )}
                      </article>
                    )
                  })}

                  {(ai.busy || (ai.error && ai.answer && !ai.complete)) && (
                    <article className={`chat-turn is-assistant ${ai.busy ? 'is-streaming' : 'is-incomplete'}`}>
                      <div className="chat-assistant-row">
                        <div className="chat-avatar" aria-hidden="true">
                          <Bot size={18} />
                        </div>
                        <div className="chat-assistant-body">
                          <div className="chat-turn-meta">
                            <strong>{currentModel || 'CatHub AI'}</strong>
                            <span className="chat-streaming-tag">{ai.busy ? 'gerando…' : 'resposta incompleta'}</span>
                          </div>
                          {ai.lastSources.length > 0 && (
                            <div className="ai-sources">
                              <span className="ai-sources-label">Fontes:</span>
                              {ai.lastSources.map((src) =>
                                src.url && (src.origin === 'web' || src.url.startsWith('/api/')) ? (
                                  <a
                                    key={src.id}
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="ai-source-chip is-web"
                                    title={src.snippet || src.url}
                                  >
                                    <Globe size={12} aria-hidden="true" />
                                    <span>{src.title}</span>
                                    {src.web && (
                                      <span className={`ai-source-badge ${src.web.readStatus === 'page' ? 'is-page' : 'is-snippet'}`}>
                                        {src.web.readStatus === 'page' ? 'trechos lidos' : 'só busca'}
                                      </span>
                                    )}
                                    <ExternalLink size={10} aria-hidden="true" />
                                  </a>
                                ) : (
                                  <button
                                    key={src.id}
                                    type="button"
                                    className="ai-source-chip"
                                    onClick={() => onOpenNote(src.id)}
                                  >
                                    <FileText size={12} aria-hidden="true" />
                                    <span>{src.title}</span>
                                  </button>
                                )
                              )}
                            </div>
                          )}
                          {ai.busy && (ai.useDeepResearch || ai.notebookId) && ai.researchDetail && (
                            <div className="ai-research-progress" role="status">
                              <div className="ai-research-progress-head">
                                <Sparkles size={14} aria-hidden="true" />
                                <span>{ai.researchDetail}</span>
                              </div>
                              {ai.researchQueries.length > 0 && (
                                <div className="ai-research-queries">
                                  {ai.researchQueries.map((q) => (
                                    <span key={q} className="ai-research-query-pill">
                                      {q}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                          {ai.answer ? (
                            <MarkdownMessage content={ai.answer} />
                          ) : (
                            <p className="chat-thinking-placeholder">
                              <LoaderCircle size={15} className="spin" />{' '}
                              {ai.useDeepResearch
                                ? ai.researchDetail || 'Executando pesquisa profunda…'
                                : ai.useWebSearch
                                  ? 'Pesquisando na internet…'
                                  : 'Preparando resposta…'}
                            </p>
                          )}
                        </div>
                      </div>
                    </article>
                  )}
                </div>
              )}

              {ai.error && (
                <p role="alert" className="ai-error chat-ws-alert">
                  {ai.error}
                </p>
              )}
            </div>
          </div>

          <div className="chat-ws-dock">
            <form
              className={`chat-ws-composer ${fileDragOver ? 'is-drop-target' : ''}`}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('Files')) {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'copy'
                  setFileDragOver(true)
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setFileDragOver(false)
                }
              }}
              onDrop={(e) => {
                if (e.dataTransfer.files?.length) {
                  e.preventDefault()
                  setFileDragOver(false)
                  if (ai.notebookId) { setAsideTab('notebooks'); setSidebarOpen(true); ai.setError('Adicione esses arquivos nas fontes do caderno.'); return }
                  const all = Array.from(e.dataTransfer.files)
                  const imgs = all.filter((f) => f.type.startsWith('image/'))
                  const docs = all.filter((f) => !f.type.startsWith('image/'))
                  if (imgs.length) void ai.addAttachedImages(imgs)
                  if (docs.length) void ai.addAttachedFiles(docs)
                }
              }}
              onSubmit={(e) => {
                e.preventDefault()
                submitPrompt()
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                accept=".txt,.md,.markdown,.json,.csv,.ts,.tsx,.js,.jsx,.mjs,.cjs,.py,.rs,.go,.java,.c,.cpp,.h,.hpp,.cs,.php,.rb,.html,.css,.scss,.sql,.yaml,.yml,.toml,.xml,.sh,.ps1,.bat,.log,.ini"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void ai.addAttachedFiles(e.target.files)
                    e.target.value = ''
                  }
                }}
              />
              <input
                ref={imageInputRef}
                type="file"
                multiple
                hidden
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void ai.addAttachedImages(e.target.files)
                    e.target.value = ''
                  }
                }}
              />
              <div className="chat-composer-context">
                {ai.notebookId ? <button type="button" className="chat-context-btn" disabled={ai.busy} onClick={() => { setAsideTab('notebooks'); setSidebarOpen(true) }}><BookOpen size={13} /> Fontes do caderno</button> : <>
                <button
                  type="button"
                  className="chat-context-btn"
                  title="Anexar imagem"
                  disabled={ai.busy}
                  onClick={() => imageInputRef.current?.click()}
                >
                  <ImagePlus size={13} /> Imagem
                </button>
                <button
                  type="button"
                  className="chat-context-btn"
                  title="Anexar arquivo de texto ou código"
                  disabled={ai.busy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Paperclip size={13} /> Arquivo
                </button>
                <button
                  type="button"
                  className="chat-context-btn"
                  title="Anexar notas da biblioteca"
                  onClick={() => setSourcePickerOpen(true)}
                >
                  <Plus size={13} /> Notas
                </button>
                <label
                  className={`ai-context-chip ${ai.useLibraryRag ? 'is-active' : ''}`}
                  title="Buscar automaticamente na biblioteca"
                >
                  <input
                    type="checkbox"
                    checked={ai.useLibraryRag}
                    disabled={ai.busy}
                    onChange={(e) => ai.setUseLibraryRag(e.target.checked)}
                  />
                  <Sparkles size={13} aria-hidden="true" />
                  <span>Biblioteca</span>
                </label>
                <label
                  className={`ai-context-chip ${ai.useWebSearch ? 'is-active' : ''}`}
                  title="Busca na web; modelos locais também recebem trechos das páginas. Para direcionar os sites, escreva site:dominio na pergunta."
                >
                  <input
                    type="checkbox"
                    checked={ai.useWebSearch}
                    disabled={ai.busy}
                    onChange={(e) => ai.setUseWebSearch(e.target.checked)}
                  />
                  <Globe size={13} aria-hidden="true" />
                  <span>Web</span>
                </label>
                <label
                  className={`ai-context-chip ${ai.useDeepResearch ? 'is-active' : ''}`}
                  title="Pesquisa Profunda: consultas por ângulos diferentes, busca na web e nas notas, leitura de trechos relevantes e síntese com fontes."
                >
                  <input
                    type="checkbox"
                    checked={ai.useDeepResearch}
                    disabled={ai.busy}
                    onChange={(e) => ai.setUseDeepResearch(e.target.checked)}
                  />
                  <Sparkles size={13} aria-hidden="true" />
                  <span>Pesquisa Profunda</span>
                </label>
                {ai.attachedImages.map((img) => (
                  <span key={img.id} className="chat-attached-chip chat-image-chip">
                    <img src={img.dataUrl} alt={img.name} className="chat-image-thumb" />
                    <span>{img.name}</span>
                    <button
                      type="button"
                      className="chat-img-ocr-btn"
                      title="Extrair texto via OCR"
                      disabled={img.ocrBusy || ai.busy}
                      onClick={() => void ai.convertImageToOcrAttachment(img.id)}
                    >
                      <ScanText size={12} /> {img.ocrBusy ? 'OCR…' : 'OCR'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remover imagem ${img.name}`}
                      onClick={() => ai.removeAttachedImage(img.id)}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {ai.attachedFiles.map((file) => (
                  <span
                    key={file.id}
                    className="chat-attached-chip chat-file-chip"
                    title={
                      file.truncated
                        ? `${file.name} (truncado aos primeiros ${file.content.length} caracteres)`
                        : `${file.name} (${file.content.length} caracteres)`
                    }
                  >
                    <FileCode2 size={12} aria-hidden="true" />
                    <span>
                      {file.name}
                      {file.truncated ? ' · parcial' : ''}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remover arquivo ${file.name}`}
                      onClick={() => ai.removeAttachedFile(file.id)}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {ai.attachedPages.map((note) => (
                  <span key={note.id} className="chat-attached-chip">
                    <FileText size={12} aria-hidden="true" />
                    <span>{note.title}</span>
                    <button
                      type="button"
                      aria-label={`Remover nota ${note.title}`}
                      onClick={() => ai.removeAttachedPage(note.id)}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                </>}
              </div>

              <textarea
                ref={textareaRef}
                aria-label="Mensagem para o Chat de IA"
                rows={2}
                maxLength={4000}
                value={ai.prompt}
                disabled={!enabled}
                placeholder={
                  enabled ? ai.notebookId ? 'Pergunte sobre as fontes selecionadas…' : 'Envie uma mensagem…' : 'Conecte um modelo de IA para começar…'
                }
                onChange={(e) => ai.setPrompt(e.target.value)}
                onPaste={(e) => {
                  if (ai.notebookId) return
                  const cd = e.clipboardData
                  if (!cd) return
                  const fromItems: File[] = []
                  if (cd.items?.length) {
                    for (const item of Array.from(cd.items)) {
                      if (item.kind === 'file' && item.type.startsWith('image/')) {
                        const file = item.getAsFile()
                        if (file) fromItems.push(file)
                      }
                    }
                  }
                  const imgs = fromItems.length
                    ? fromItems
                    : Array.from(cd.files || []).filter((f) => f.type.startsWith('image/'))
                  if (imgs.length) {
                    e.preventDefault()
                    void ai.addAttachedImages(imgs)
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !ai.busy) {
                    e.preventDefault()
                    submitPrompt()
                  }
                }}
              />

              <div className="chat-composer-bar">
                <div className="chat-composer-meta">
                  <label className="chat-mode-compact" title="Estilo de resposta">
                    {ai.chatMode === 'tutor' && <GraduationCap size={13} aria-hidden="true" />}
                    <select
                      aria-label="Modo de conversa"
                      value={ai.chatMode}
                      disabled={ai.busy}
                      onChange={(e) => ai.setChatMode(e.target.value as typeof ai.chatMode)}
                    >
                      <option value="unrestricted">Livre</option>
                      <option value="standard">Padrão</option>
                      <option value="coding">Código</option>
                      <option value="tutor">Tutor</option>
                    </select>
                  </label>
                  <span className="chat-composer-hint">
                    {ai.status || currentModel || 'Offline'}
                  </span>
                </div>
                <div className="chat-composer-actions">
                  {ai.busy ? (
                    <button
                      key="stop-generation"
                      type="button"
                      className="btn secondary chat-send-btn"
                      aria-label="Parar geração"
                      onClick={(event) => {
                        event.preventDefault()
                        ai.cancel()
                      }}
                    >
                      <Square size={15} /> Parar
                    </button>
                  ) : (
                    <button
                      key="send-message"
                      type="submit"
                      className="btn primary chat-send-btn"
                      aria-label="Enviar mensagem"
                      disabled={
                        !readyToChat ||
                        (!ai.prompt.trim() && !ai.attachedFiles.length && !ai.attachedImages.length)
                      }
                    >
                      <Send size={15} /> Enviar
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </main>
      </div>

      {sourcePickerOpen && (
        <ChatSourcePicker
          pages={pages}
          selected={ai.attachedPages}
          onToggle={ai.toggleAttachedPage}
          onClear={ai.clearAttachedPages}
          onClose={() => setSourcePickerOpen(false)}
        />
      )}

      {profileDialogOpen && currentModel && (
        <Dialog
          labelledBy="chat-profile-title"
          className="chat-profile-dialog"
          onClose={() => setProfileDialogOpen(false)}
        >
          <header className="modal-heading">
            <div>
              <h2 id="chat-profile-title">Perfil de {currentModel}</h2>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label="Fechar perfil"
              onClick={() => setProfileDialogOpen(false)}
            >
              <X size={18} />
            </button>
          </header>
          <form
            className="ai-profile-card chat-profile-form"
            onSubmit={(e) => {
              e.preventDefault()
              void work(async () => {
                await ai.saveProfile({ ...profileDraft, model: currentModel })
                setProfileDialogOpen(false)
              })
            }}
          >
            <div className="ai-presets-row" role="group" aria-label="Estilo de resposta">
              {chatPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`ai-preset-btn ${
                    Math.abs(profileDraft.temperature - preset.temperature) < 0.05
                      ? 'is-active'
                      : ''
                  }`}
                  onClick={() =>
                    setProfileDraft((p) => ({
                      ...p,
                      temperature: preset.temperature,
                      topP: preset.topP,
                      repeatPenalty: preset.repeatPenalty
                    }))
                  }
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="ai-profile-grid">
              <label>
                Temperatura ({profileDraft.temperature.toFixed(2)})
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={profileDraft.temperature}
                  onChange={(e) =>
                    setProfileDraft((p) => ({ ...p, temperature: Number(e.target.value) }))
                  }
                />
              </label>
              <label>
                Anti-repetição ({profileDraft.repeatPenalty.toFixed(2)})
                <input
                  type="range"
                  min={1}
                  max={1.5}
                  step={0.05}
                  value={profileDraft.repeatPenalty}
                  onChange={(e) =>
                    setProfileDraft((p) => ({ ...p, repeatPenalty: Number(e.target.value) }))
                  }
                />
              </label>
              <label>
                Contexto (tokens)
                <input
                  type="number"
                  min={1024}
                  max={32768}
                  step={512}
                  value={profileDraft.numCtx}
                  onChange={(e) =>
                    setProfileDraft((p) => ({ ...p, numCtx: Number(e.target.value) || 4096 }))
                  }
                />
              </label>
              <label>
                Limite de resposta
                <input
                  type="number"
                  min={128}
                  max={8192}
                  step={128}
                  value={profileDraft.numPredict}
                  onChange={(e) =>
                    setProfileDraft((p) => ({ ...p, numPredict: Number(e.target.value) || 2048 }))
                  }
                />
              </label>
            </div>
            <label className="ai-check">
              <input
                type="checkbox"
                checked={profileDraft.think}
                onChange={(e) => setProfileDraft((p) => ({ ...p, think: e.target.checked }))}
              />
              Modo de raciocínio estendido (Qwen3 / DeepSeek-R1)
            </label>
            <label className="ai-profile-prompt">
              Instrução de sistema do modelo
              <textarea
                rows={3}
                maxLength={2000}
                placeholder="Instruções opcionais…"
                value={profileDraft.systemPrompt}
                onChange={(e) =>
                  setProfileDraft((p) => ({ ...p, systemPrompt: e.target.value }))
                }
              />
            </label>
            <div className="chat-source-footer">
              <button
                type="button"
                className="btn secondary"
                onClick={() => setProfileDialogOpen(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn primary" disabled={working}>
                Salvar perfil
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
