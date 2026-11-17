import { useEffect, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronRight,
  Edit3,
  FileCode2,
  FileJson,
  Menu,
  MessageSquare,
  Moon,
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
  ChatModelSelector,
  ChatSettingsPanel,
  ChatThreadView
} from './ChatPrimitives'
import type { ArchiveFilter, ConversationStorage } from './types'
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

const formatShortDate = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(iso))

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

  const active = chat.activeConversation
  const canPersist = Boolean(chat.info?.settings.persistenceEnabled)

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
        <div className="sidebar-search">
          <Search size={17} />
          <input
            data-global-search
            aria-label="Buscar no histórico do chat"
            placeholder="Buscar conversas e mensagens…"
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

        <div className="chat-sidebar-controls">
          <div className="chat-filter-pills" role="group" aria-label="Filtro de conversas">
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
                className={`tag-pill ${chat.archiveFilter === value ? 'tag-active' : ''}`}
                onClick={() => chat.setArchiveFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="chat-new-row">
            <label className="chat-storage-select-label">
              <span className="sr-only">Armazenamento da nova conversa</span>
              <select
                aria-label="Armazenamento da nova conversa"
                value={canPersist ? chat.preferredStorage : 'temporary'}
                disabled={!canPersist || chat.working || chat.busy}
                onChange={(e) =>
                  chat.setPreferredStorage(e.target.value as ConversationStorage)
                }
              >
                <option value="temporary">Temporária (memória)</option>
                <option value="persistent" disabled={!canPersist}>
                  Persistente (SQLite)
                </option>
              </select>
            </label>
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
          </div>
        </div>

        <div className="sidebar-section-title">
          <span>CONVERSAS ({chat.totalConversations})</span>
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
                        <div className="chat-conv-meta">
                          <strong>{conv.title}</strong>
                          <small>
                            {conv.storage === 'persistent' ? 'Persistente' : 'Temporária'}
                            {conv.model ? ` · ${conv.model}` : ''}
                            {conv.archived ? ' · Arquivada' : ''} ·{' '}
                            {formatShortDate(conv.updatedAt)}
                          </small>
                        </div>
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
                ? 'Nenhuma conversa encontrada para esta busca.'
                : 'Nenhuma conversa iniciada. Clique em Nova conversa.'}
            </div>
          )}
        </div>
      </PrimarySidebar>

      <Workspace className="cat-chat-workspace">
        <header className="topbar cat-chat-topbar">
          <div className="topbar-left">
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
            <span className="breadcrumb">
              <span>Cat Chat</span>
              <ChevronRight size={14} />
              <strong>{active ? active.title : 'Nova conversa'}</strong>
            </span>
            {active && (
              <span
                className={`chat-storage-badge ${
                  active.storage === 'persistent' ? 'is-persistent' : 'is-temp'
                }`}
              >
                {active.storage === 'persistent' ? 'Persistente' : 'Temporária'}
              </span>
            )}
          </div>

          <div className="topbar-actions cat-chat-topbar-actions">
            <ChatModelSelector />

            <button
              type="button"
              className="btn secondary chat-mode-switch-btn"
              aria-label="Modo lateral"
              title="Recolher para o painel lateral e voltar ao Cat Study"
              onClick={chat.collapseToLateral}
            >
              <PanelRightOpen size={16} />
              <span className="desktop-only">Modo lateral</span>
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
          <div className="cat-chat-container">
            {active && (
              <section className="cat-chat-thread-toolbar" aria-label="Ações da conversa ativa">
                {headerRenaming ? (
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
                    <button type="submit" className="btn primary">
                      Salvar título
                    </button>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => {
                        setHeaderRenaming(false)
                        setHeaderTitle(active.title)
                      }}
                    >
                      Cancelar
                    </button>
                  </form>
                ) : (
                  <div className="cat-chat-title-row">
                    <h1>{active.title}</h1>
                    <div className="cat-chat-thread-buttons">
                      <button
                        type="button"
                        className="btn secondary sm-btn"
                        disabled={chat.busy || chat.working}
                        onClick={() => {
                          setHeaderTitle(active.title)
                          setHeaderRenaming(true)
                        }}
                      >
                        <Edit3 size={14} /> Renomear
                      </button>

                      <button
                        type="button"
                        className="btn secondary sm-btn"
                        disabled={chat.busy || chat.working}
                        onClick={() =>
                          void chat.setConversationArchived(active.id, !active.archived)
                        }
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
                        className="btn secondary sm-btn"
                        disabled={chat.busy || chat.working}
                        onClick={() => void chat.exportConversation(active.id, 'markdown')}
                      >
                        <FileCode2 size={14} /> Exportar Markdown
                      </button>

                      <button
                        type="button"
                        className="btn secondary sm-btn"
                        disabled={chat.busy || chat.working}
                        onClick={() => void chat.exportConversation(active.id, 'json')}
                      >
                        <FileJson size={14} /> Exportar JSON
                      </button>

                      <button
                        type="button"
                        className="btn secondary sm-btn danger-btn"
                        disabled={chat.busy || chat.working}
                        onClick={() => {
                          if (confirm(`Excluir "${active.title}" definitivamente?`)) {
                            void chat.deleteConversation(active.id)
                          }
                        }}
                      >
                        <Trash2 size={14} /> Excluir
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            <ChatSettingsPanel openByDefault={false} />

            <ChatThreadView />

            <ChatComposer />
          </div>
        </main>
      </Workspace>
    </AppShell>
  )
}
