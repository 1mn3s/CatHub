import { useId, useState } from 'react'
import { Command, Keyboard, PanelRightClose, PanelRightOpen, X } from 'lucide-react'
import { Dialog } from './Dialog'
import { useOptionalAIActions } from '../features/ai/AIContext'

export function SidebarTools({
  showPalette = true,
  showRightAside = true
}: {
  showPalette?: boolean
  showRightAside?: boolean
} = {}) {
  const [help, setHelp] = useState(false)
  const helpId = useId()
  const ai = useOptionalAIActions()
  return (
    <>
      {showRightAside && ai && (
        <button
          type="button"
          className={`icon-btn header-icon-btn ${ai.open ? 'active-action' : ''}`}
          title={
            ai.open
              ? 'Ocultar painel lateral direito · CatHub AI (Alt+Shift+A)'
              : 'Abrir painel lateral direito · CatHub AI (Alt+Shift+A)'
          }
          aria-label="CatHub AI"
          aria-pressed={ai.open}
          onClick={() => ai.setOpen(!ai.open)}
        >
          {ai.open ? (
            <PanelRightClose size={20} aria-hidden="true" />
          ) : (
            <PanelRightOpen size={20} aria-hidden="true" />
          )}
        </button>
      )}
      {showPalette && (
        <button
          type="button"
          className="icon-btn header-icon-btn"
          title="Paleta de comandos (Ctrl+Shift+K)"
          aria-label="Paleta de comandos"
          onClick={() => window.dispatchEvent(new CustomEvent('cathub:open-palette'))}
        >
          <Command size={20} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="icon-btn header-icon-btn"
        title="Atalhos de teclado"
        aria-label="Atalhos de teclado"
        onClick={() => setHelp(true)}
        aria-haspopup="dialog"
      >
        <Keyboard size={20} aria-hidden="true" />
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
          <dl className="shortcut-list">
            <div>
              <dt>Biblioteca</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>1</kbd>
              </dd>
            </div>
            <div>
              <dt>Planejamento de estudos</dt>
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
              <dt>Chat de IA</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>4</kbd>
              </dd>
            </div>
            <div>
              <dt>Flashcards</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>5</kbd>
              </dd>
            </div>
            <div>
              <dt>Grafo de conhecimento</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>6</kbd>
              </dd>
            </div>
            <div>
              <dt>Agenda Conectada (plugin)</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>7</kbd>
              </dd>
            </div>
            <div>
              <dt>Gestão Financeira (plugin)</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>8</kbd>
              </dd>
            </div>
            <div>
              <dt>Central de Plugins (Hub)</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>9</kbd>
              </dd>
            </div>
            <div>
              <dt>Painel lateral direito (IA)</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>A</kbd>
              </dd>
            </div>
            <div>
              <dt>Buscar</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>P / K</kbd>
              </dd>
            </div>
            <div>
              <dt>Localizar / substituir</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>F / H</kbd>
              </dd>
            </div>
            <div>
              <dt>Salvar</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>S</kbd>
              </dd>
            </div>
            <div>
              <dt>Fechar modal ou menu</dt>
              <dd>
                <kbd>Esc</kbd>
              </dd>
            </div>
            <div>
              <dt>Paleta de comandos</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>K</kbd>
              </dd>
            </div>
            <div>
              <dt>Seleção em lote</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>A</kbd> · <kbd>Shift</kbd> + Clique · <kbd>Del</kbd>
              </dd>
            </div>
            <div>
              <dt>Editor: formatação e blocos</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>B / I</kbd> · <kbd>$x^2$</kbd> · <kbd>[] </kbd> · <kbd>$$ </kbd> · <kbd>/</kbd> · <kbd>[[</kbd>
              </dd>
            </div>
            <div>
              <dt>Editor: recuo, mover e duplicar</dt>
              <dd>
                <kbd>Tab</kbd> / <kbd>Shift</kbd>+<kbd>Tab</kbd> · <kbd>Alt</kbd>+<kbd>↑ / ↓</kbd> · <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd>
              </dd>
            </div>
            <div>
              <dt>Editor: sair de bloco / título</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>Enter</kbd> · <kbd>Enter</kbd> no título
              </dd>
            </div>
            <div>
              <dt>Flashcards: revelar e avaliar</dt>
              <dd>
                <kbd>Espaço</kbd> · <kbd>1</kbd>–<kbd>4</kbd>
              </dd>
            </div>
            <div>
              <dt>Configurações</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>,</kbd>
              </dd>
            </div>
            <div>
              <dt>Rascunho rápido</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>N</kbd>
              </dd>
            </div>
          </dl>
        </Dialog>
      )}
    </>
  )
}
