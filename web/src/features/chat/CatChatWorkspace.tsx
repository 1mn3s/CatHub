import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  Check,
  Edit3,
  FileCode2,
  FileJson,
  Menu,
  MessageSquare,
  Moon,
  MoreHorizontal,
  PanelRightOpen,
  Plus,
  Search,
  Settings2,
  Sun,
  Trash2,
  X
} from 'lucide-react'
import { PrimarySidebar, SidebarProfile } from '../../components/AppSidebar'
import {
  AppShell,
  AssistantPanelToggle,
  LeftPanelToggle,
  Workspace
} from '../../components/WorkspaceLayout'
import { useCatChat } from './ChatContext'
import {
  ChatComposer,
  ChatConversationPagination,
  ChatModelSelector,
  ChatThreadView
} from './ChatPrimitives'
import type { ArchiveFilter } from './types'
import { ChatAsideNavigation, ChatAsidePanel } from './ChatAside'
import '../ai/ai.css'
import './chat.css'

type Props = {
  username: string
  theme: 'dark' | 'light'
  onTheme: () => void
  onSettings: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
}

export function CatChatWorkspace({
  username,
  theme,
  onTheme,
  onSettings,
  onLibrary,
  onCurriculum,
  onDashboard
}: Props) {
  const chat = useCatChat()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [headerRenaming, setHeaderRenaming] = useState(false)
  const [headerTitle, setHeaderTitle] = useState('')
  const menuRef = useRef<HTMLDetailsElement>(null)

  const active = chat.activeConversation

  useEffect(() => {
    if (active) {
      setHeaderTitle(active.title)
      setHeaderRenaming(false)
    }
  }, [active?.id, active?.title])

  const submitHeaderRename = async () => {
    if (!active) return
    const ok = await chat.renameConversation(active.id, headerTitle)
    if (ok) setHeaderRenaming(false)
  }

  const closeMenu = () => {
    if (menuRef.current) menuRef.current.open = false
  }

  return (
    <AppShell className="cat-chat-shell">
      <PrimarySidebar
        active="chat"
        open={sidebarOpen}
        onOpen={() => setSidebarOpen(true)}
        onClose={() => setSidebarOpen(false)}
        onLibrary={() => {
          chat.exitExpanded()
          onLibrary()
        }}
        onCurriculum={() => {
          chat.exitExpanded()
          onCurriculum()
        }}
        onDashboard={() => {
          chat.exitExpanded()
          onDashboard()
        }}
        footer={
          <SidebarProfile
            username={username}
            actions={
              <button
                type="button"
                className="icon-btn"
                title="Configurações"
                onClick={onSettings}
              >
                <Settings2 size={18} />
              </button>
            }
          />
        }
      >
        <ChatAsideNavigation />
        {chat.asideView === 'conversations' ? <>
        <div className="chat-sidebar-top">
          <button
            type="button"
            className="btn primary chat-new-btn"
            disabled={chat.working || chat.busy}
            onClick={() =>
              void (async () => {
                const created = await chat.createConversation()
                if (created) setSidebarOpen(false)
              })()
            }
          >
            <Plus size={16} /> Nova conversa
          </button>

          <div className="sidebar-search chat-sidebar-search">
            <Search size={16} />
            <input
              data-global-search
              aria-label="Buscar no histórico do chat"
              placeholder="Buscar conversas…"
              maxLength={200}
              value={chat.searchQuery}
              onChange={(e) => chat.setSearchQuery(e.target.value)}
            />
            {chat.searchQuery && (
              <button
                type="button"
                title="Limpar busca do chat"
                aria-label="Limpar busca do chat"
                onClick={() => chat.setSearchQuery('')}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="chat-filter-tabs" role="group" aria-label="Filtro de conversas">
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
                className={`chat-filter-tab ${chat.archiveFilter === value ? 'is-active' : ''}`}
                onClick={() => chat.setArchiveFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="tree-list chat-conv-list" aria-busy={chat.loadingList}>
          {chat.loadingList && !chat.conversations.length ? (
            <p className="empty-mini" role="status">
              Buscando conversas…
            </p>
          ) : chat.conversations.length ? (
            chat.conversations.map((conv) => {
              const isSelected = conv.id === chat.activeId
              const isEditing = editingId === conv.id
              return (
                <div
                  key={conv.id}
                  className={`chat-conv-item ${isSelected ? 'selected' : ''}`}
                >
                  {isEditing ? (
                    <form
                      className="chat-conv-rename-form"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void (async () => {
                          if (await chat.renameConversation(conv.id, editingTitle)) {
                            setEditingId(null)
                          }
                        })()
                      }}
                    >
                      <input
                        aria-label="Novo título da conversa"
                        value={editingTitle}
                        maxLength={160}
                        autoFocus
                        onChange={(e) => setEditingTitle(e.target.value)}
                      />
                      <button type="submit" className="icon-btn sm" aria-label="Salvar título">
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn sm"
                        aria-label="Cancelar edição"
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
                          void chat.selectConversation(conv.id)
                          setSidebarOpen(false)
                        }}
                      >
                        <MessageSquare size={15} />
                        <span className="chat-conv-title">{conv.title}</span>
                      </button>
                      <div className="chat-conv-item-actions">
                        <button
                          type="button"
                          className="icon-btn sm"
                          title="Renomear conversa"
                          aria-label={`Renomear ${conv.title}`}
                          disabled={chat.busy || chat.working}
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
                          title="Excluir conversa"
                          aria-label={`Excluir ${conv.title}`}
                          disabled={chat.busy || chat.working}
                          onClick={() => {
                            if (confirm(`Excluir "${conv.title}" definitivamente?`)) {
                              void chat.deleteConversation(conv.id)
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
          ) : (
            <div className="empty-mini" role="status">
              {chat.searchQuery
                ? 'Nenhuma conversa encontrada.'
                : 'Nenhuma conversa iniciada.'}
            </div>
          )}
        </div>
        <ChatConversationPagination />
        </> : <ChatAsidePanel />}
      </PrimarySidebar>

      <Workspace className="cat-chat-workspace">
        <header className="topbar cat-chat-topbar">
          <div className="topbar-left cat-chat-header-left">
            <button
              type="button"
              className="icon-btn mobile-only"
              aria-label="Abrir menu"
              aria-controls="app-sidebar"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={20} />
            </button>
            <LeftPanelToggle />

            {headerRenaming && active ? (
              <form
                className="cat-chat-title-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  void submitHeaderRename()
                }}
              >
                <input
                  aria-label="Título da conversa"
                  value={headerTitle}
                  maxLength={160}
                  autoFocus
                  onChange={(e) => setHeaderTitle(e.target.value)}
                />
                <button type="submit" className="btn primary sm-btn">
                  Salvar título
                </button>
                <button
                  type="button"
                  className="btn quiet sm-btn"
                  onClick={() => {
                    setHeaderRenaming(false)
                    setHeaderTitle(active.title)
                  }}
                >
                  Cancelar
                </button>
              </form>
            ) : (
              <div className="cat-chat-header-title">
                <h1>{active ? active.title : 'Cat Chat'}</h1>
                {active && (
                  <details ref={menuRef} className="chat-actions-menu">
                    <summary
                      className="icon-btn sm"
                      aria-label="Ações da conversa"
                      title="Ações da conversa"
                    >
                      <MoreHorizontal size={17} />
                    </summary>
                    <div className="chat-actions-dropdown" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        disabled={chat.busy || chat.working}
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
                        disabled={chat.busy || chat.working}
                        onClick={() => {
                          closeMenu()
                          void chat.setConversationArchived(active.id, !active.archived)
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
                        disabled={chat.busy || chat.working}
                        onClick={() => {
                          closeMenu()
                          void chat.exportConversation(active.id, 'markdown')
                        }}
                      >
                        <FileCode2 size={14} /> Exportar Markdown
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        disabled={chat.busy || chat.working}
                        onClick={() => {
                          closeMenu()
                          void chat.exportConversation(active.id, 'json')
                        }}
                      >
                        <FileJson size={14} /> Exportar JSON
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        className="is-danger"
                        disabled={chat.busy || chat.working}
                        onClick={() => {
                          closeMenu()
                          if (confirm(`Excluir "${active.title}" definitivamente?`)) {
                            void chat.deleteConversation(active.id)
                          }
                        }}
                      >
                        <Trash2 size={14} /> Excluir
                      </button>
                    </div>
                  </details>
                )}
              </div>
            )}
          </div>

          <div className="topbar-actions cat-chat-topbar-actions">
            <ChatModelSelector />

            <button
              type="button"
              className="icon-btn"
              aria-label="Modo lateral"
              title="Recolher para o painel lateral"
              onClick={chat.collapseToLateral}
            >
              <PanelRightOpen size={18} />
            </button>

            <AssistantPanelToggle />

            <button
              type="button"
              className="icon-btn"
              title="Trocar tema"
              aria-label="Trocar tema"
              onClick={onTheme}
            >
              {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </button>

            <button
              type="button"
              className="icon-btn"
              title="Configurações"
              aria-label="Configurações"
              onClick={onSettings}
            >
              <Settings2 size={19} />
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="cat-chat-main">
          <div className="cat-chat-viewport">
            <div className="cat-chat-stream">
              <ChatThreadView />
            </div>
          </div>

          <div className="cat-chat-dock">
            <div className="cat-chat-dock-inner">
              <ChatComposer />
            </div>
          </div>
        </main>
      </Workspace>
    </AppShell>
  )
}
