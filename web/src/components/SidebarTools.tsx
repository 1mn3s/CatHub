import { useId, useState } from 'react'
import { Command, Keyboard, X } from 'lucide-react'
import { Dialog } from './Dialog'

export function SidebarTools({ showPalette = true }: { showPalette?: boolean } = {}) {
  const [help, setHelp] = useState(false)
  const helpId = useId()
  return (
    <>
      {showPalette && (
        <button
          type="button"
          className="icon-btn header-icon-btn"
          title="Paleta de comandos (Ctrl+Shift+K)"
          aria-label="Paleta de comandos"
          onClick={() => window.dispatchEvent(new CustomEvent('cathub:open-palette'))}
        >
          <Command size={21} aria-hidden="true" />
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
        <Keyboard size={21} aria-hidden="true" />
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
              <dt>Chat de IA local</dt>
              <dd>
                <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>4</kbd>
              </dd>
            </div>
            <div>
              <dt>Flashcards (Revisão ativa SM-2)</dt>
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
              <dt>Buscar na Biblioteca ou Plano</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>P / K</kbd>
              </dd>
            </div>
            <div>
              <dt>Localizar / substituir dentro da nota</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>F / H</kbd>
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
              <dt>Paleta de comandos (Alt+Enter abre dividido)</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>K</kbd>
              </dd>
            </div>
            <div>
              <dt>Na biblioteca: selecionar tudo / intervalo / excluir</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>A</kbd> · <kbd>Shift</kbd> + Clique · <kbd>Del</kbd>
              </dd>
            </div>
            <div>
              <dt>No editor: negrito / itálico / fórmula / blocos</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>B / I</kbd> · <kbd>$x^2$</kbd> · <kbd>/</kbd> · <kbd>[[</kbd>
              </dd>
            </div>
            <div>
              <dt>Nos Flashcards: revelar e avaliar (Errei–Fácil)</dt>
              <dd>
                <kbd>Espaço</kbd> · <kbd>1</kbd>–<kbd>4</kbd>
              </dd>
            </div>
            <div>
              <dt>Abrir Configurações do sistema</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>,</kbd>
              </dd>
            </div>
            <div>
              <dt>Abrir / fechar Rascunho rápido (Scratchpad)</dt>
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
