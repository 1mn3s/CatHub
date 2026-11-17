import { useId, useState } from 'react'
import { Bot, Keyboard, X } from 'lucide-react'
import { Dialog } from './Dialog'
import { useAI } from '../features/ai/AIContext'

export function HeaderShortcutsButton() {
  const [help, setHelp] = useState(false)
  const helpId = useId()
  return (
    <>
      <button
        type="button"
        className="icon-btn desktop-only"
        title="Atalhos de teclado"
        aria-label="Atalhos de teclado"
        aria-haspopup="dialog"
        onClick={() => setHelp(true)}
      >
        <Keyboard size={18} aria-hidden="true" />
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
              <dt>Cat Chat</dt>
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
              <dt>Buscar na seção atual</dt>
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
    </>
  )
}

export function HeaderStudyAIStatus() {
  const ai = useAI()
  const isLocal = ai.info?.settings.mode === 'LOCAL_SERVER'
  return (
    <button
      type="button"
      className={`header-ai-chip ${ai.open ? 'is-active' : ''}`}
      aria-expanded={ai.open}
      aria-label="Abrir CatStudy AI"
      title="Status da IA do Cat Study"
      onClick={() => ai.setOpen(!ai.open)}
    >
      <Bot size={15} aria-hidden="true" />
      <span className="desktop-only">IA</span>
      <small>{isLocal ? 'Local' : 'OFF'}</small>
    </button>
  )
}

export function SidebarTools() {
  return null
}
