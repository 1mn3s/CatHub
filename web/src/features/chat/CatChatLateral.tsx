import { useEffect, useId, useState } from 'react'
import {
  Maximize2,
  MessageSquare,
  Plus,
  Settings2,
  Square,
  Trash2,
  X
} from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import { PanelResizer } from '../../components/WorkspaceLayout'
import { useCatChat } from './ChatContext'
import {
  ChatComposer,
  ChatConversationPagination,
  ChatModelSelector,
  ChatThreadView
} from './ChatPrimitives'
import '../ai/ai.css'
import './chat.css'

export function CatChatLateral() {
  const chat = useCatChat()
  const titleId = useId()
  const [mobile, setMobile] = useState(() => matchMedia('(max-width: 840px)').matches)

  useEffect(() => {
    const query = matchMedia('(max-width: 840px)')
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  const content = (
    <>
      <header className="ai-heading cat-chat-lateral-header">
        <div>
          <MessageSquare size={18} aria-hidden="true" />
          <h2 id={titleId}>Cat Chat</h2>
        </div>
        <div className="ai-header-actions">
          <button type="button" className="icon-btn" aria-label="Opções do Cat Chat" title="Opções do Cat Chat" onClick={chat.openChatPreferences}>
            <Settings2 size={16} aria-hidden="true" />
          </button>
          {chat.busy && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Cancelar geração"
              title="Cancelar geração"
              onClick={chat.cancel}
            >
              <Square size={15} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Expandir Cat Chat"
            title="Expandir para área central"
            onClick={chat.openExpanded}
          >
            <Maximize2 size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Recolher Cat Chat"
            title="Recolher painel lateral"
            onClick={chat.closeLateral}
          >
            <X size={18} />
          </button>
        </div>
      </header>

      <div className="cat-chat-lateral-toolbar">
        <div className="cat-chat-lateral-conv-row">
          <label className="cat-chat-conv-select-label">
            <span className="sr-only">Conversa ativa</span>
            <select
              aria-label="Conversa ativa"
              value={chat.activeId ?? ''}
              disabled={chat.busy || chat.working}
              onChange={(e) => {
                if (e.target.value) void chat.selectConversation(e.target.value)
              }}
            >
              {chat.activeConversation && !chat.conversations.some((c) => c.id === chat.activeId) && (
                <option value={chat.activeConversation.id}>{chat.activeConversation.title} · selecionada fora do filtro</option>
              )}
              {!chat.conversations.length && !chat.activeConversation && <option value="">Nova conversa</option>}
              {chat.conversations.map((conv) => (
                <option key={conv.id} value={conv.id}>
                  {conv.title}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Nova conversa no Cat Chat"
            title="Nova conversa"
            disabled={chat.busy || chat.working}
            onClick={() => void chat.createConversation()}
          >
            <Plus size={16} />
          </button>
          {chat.activeConversation && (
            <button
              type="button"
              className="icon-btn sm"
              aria-label="Excluir conversa ativa"
              title="Excluir conversa ativa"
              disabled={chat.busy || chat.working}
              onClick={() => {
                if (
                  chat.activeConversation &&
                  confirm(`Excluir a conversa "${chat.activeConversation.title}" definitivamente?`)
                ) {
                  void chat.deleteConversation(chat.activeConversation.id)
                }
              }}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>

        <ChatConversationPagination />
        <ChatModelSelector compact />
      </div>

      <div className="cat-chat-lateral-body">
        <ChatThreadView compact />
      </div>

      <div className="cat-chat-lateral-footer">
        <ChatComposer compact />
      </div>
    </>
  )

  return mobile ? (
    <Dialog
      labelledBy={titleId}
      className="ai-panel ai-panel-mobile cat-chat-lateral cat-chat-lateral-mobile"
      onClose={chat.closeLateral}
    >
      {content}
    </Dialog>
  ) : (
    <>
      <PanelResizer side="right" />
      <section
        className="ai-panel assistant-panel cat-chat-lateral"
        aria-labelledby={titleId}
      >
        {content}
      </section>
    </>
  )
}
