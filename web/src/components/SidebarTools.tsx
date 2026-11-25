import { useId, useState } from 'react'
import { Keyboard, X } from 'lucide-react'
import { Dialog } from './Dialog'

export function SidebarTools() {
  const [help, setHelp] = useState(false)
  const helpId = useId()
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
              <dt>Buscar na Biblioteca ou Plano</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>P / K</kbd>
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
