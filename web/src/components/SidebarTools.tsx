import { useId, useState } from 'react'
import { Bot, Keyboard, MessageSquare, PanelRight, X } from 'lucide-react'
import { Dialog } from './Dialog'
import { useAI } from '../features/ai/AIContext'
import { useCatChat } from '../features/chat/ChatContext'

export function SidebarTools() {
  const ai = useAI()
  const chat = useCatChat()
  const [help, setHelp] = useState(false)
  const helpId = useId()
  const chatStatus = chat.info
    ? chat.info.settings.mode === 'LOCAL_SERVER' && chat.info.settings.consent
      ? 'Local'
      : 'OFF'
    : 'Módulo IA'

  return (
    <div className="sidebar-tools">
      <button
        type="button"
        className="sidebar-shortcuts"
        onClick={() => setHelp(true)}
        aria-haspopup="dialog"
      >
        <Keyboard size={16} aria-hidden="true" /> Atalhos de teclado
      </button>
      <div className="sidebar-chat-row">
        <button
          type="button"
          className={`ai-launcher ${chat.expandedOpen ? 'is-active' : ''}`}
          aria-current={chat.expandedOpen ? 'page' : undefined}
          aria-label="Abrir Cat Chat"
          onClick={chat.openExpanded}
        >
          <MessageSquare size={16} aria-hidden="true" />
          <span>Cat Chat</span>
          <small>{chatStatus}</small>
        </button>
        <button
          type="button"
          className={`icon-btn sm sidebar-chat-lateral-btn ${chat.lateralOpen ? 'active-action' : ''}`}
          aria-label="Abrir Cat Chat lateral"
          title="Alternar Cat Chat lateral (Alt+Shift+C)"
          aria-expanded={chat.lateralOpen}
          onClick={chat.toggleLateral}
        >
          <PanelRight size={15} aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        className="ai-launcher"
        aria-expanded={ai.open}
        aria-label="Abrir CatStudy AI"
        onClick={() => ai.setOpen(!ai.open)}
      >
        <Bot size={16} aria-hidden="true" />
        <span>CatStudy AI</span>
        <small>
          {ai.info ? (ai.info.settings.mode === 'LOCAL_SERVER' ? 'Local' : 'OFF') : 'Opcional'}
        </small>
      </button>
      {help && (
        <Dialog labelledBy={helpId} className="settings-modal" onClose={() => setHelp(false)}>
          <div className="modal-heading">
            <h2 id={helpId}>Atalhos de teclado</h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="Fechar atalhos"
              onClick={() => setHelp(false)}
            >
              <X size={18} />
            </button>
          </div>
          <p className="dialog-intro">No Mac, use ⌘ no lugar de Ctrl e Option no lugar de Alt.</p>
          <dl className="shortcut-list">
            <div>
              <dt>Biblioteca</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>1</kbd>
              </dd>
            </div>
            <div>
              <dt>Plano de ensino</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>2</kbd>
              </dd>
            </div>
            <div>
              <dt>Painel de aprendizagem</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>3</kbd>
              </dd>
            </div>
            <div>
              <dt>Cat Chat expandido</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>4</kbd>
              </dd>
            </div>
            <div>
              <dt>Alternar painel lateral esquerdo</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>B</kbd>
              </dd>
            </div>
            <div>
              <dt>Alternar Cat Chat lateral</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>C</kbd>
              </dd>
            </div>
            <div>
              <dt>Alternar painel direito (CatStudy AI)</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>I</kbd>
              </dd>
            </div>
            <div>
              <dt>Buscar na Biblioteca ou Plano</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>K</kbd>
              </dd>
            </div>
            <div>
              <dt>Salvar nota ou conteúdo do Plano</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>S</kbd>
              </dd>
            </div>
            <div>
              <dt>Fechar menu móvel ou modal</dt>
              <dd>
                <kbd>Esc</kbd>
              </dd>
            </div>
            <div>
              <dt>No editor: negrito / itálico / desfazer</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>B / I / Z</kbd>
              </dd>
            </div>
          </dl>
          <p className="dialog-intro">
            Os atalhos de navegação respeitam o salvamento existente. Formulários de exercícios e
            avaliações continuam exigindo seus botões de registro. Atalhos podem ser reservados pelo
            navegador ou sistema operacional.
          </p>
        </Dialog>
      )}
    </div>
  )
}
