import { AlertTriangle, Copy, Download, Upload, X } from 'lucide-react'
import type { NoteDoc, Page } from '../../types'
import { Dialog } from '../../components/Dialog'

export type PageConflictState = {
  pageId: string
  expectedVersion: number | null
  currentVersion: number | null
  localTitle: string
  localText: string
  localPatch: Partial<Page>
  serverPage: Page
}

export function extractDocText(node?: NoteDoc | null): string {
  if (!node) return ''
  if (typeof node.text === 'string') return node.text
  if (!Array.isArray(node.content)) return ''
  return node.content
    .map((child) => extractDocText(child))
    .filter((part) => part.length > 0)
    .join(node.type === 'doc' ? '\n\n' : '')
}

type Props = {
  conflict: PageConflictState
  busy: boolean
  onKeepServer: () => void | Promise<void>
  onSaveAsCopy: () => void | Promise<void>
  onOverwriteServer: () => void | Promise<void>
  onClose: () => void
}

export function PageConflictDialog({
  conflict,
  busy,
  onKeepServer,
  onSaveAsCopy,
  onOverwriteServer,
  onClose
}: Props) {
  const { expectedVersion, currentVersion, localTitle, localText, serverPage } = conflict
  const serverUpdated = serverPage.updatedAt
    ? new Date(serverPage.updatedAt).toLocaleString('pt-BR')
    : ''

  return (
    <Dialog
      className="pm-dialog"
      labelledBy="page-conflict-dialog-title"
      busy={busy}
      onClose={onClose}
    >
      <div style={{ maxWidth: 820, width: '100%' }}>
        <header className="pm-dialog-header is-danger">
          <div className="pm-dialog-title-wrap">
            <div className="pm-dialog-icon is-danger">
              <AlertTriangle size={20} />
            </div>
            <div className="pm-dialog-title-text">
              <h2 id="page-conflict-dialog-title">Conflito de edição detectado</h2>
              <p>
                Esta página foi alterada em outra aba ou dispositivo
                {expectedVersion && currentVersion
                  ? ` (sua base: v${expectedVersion} · servidor: v${currentVersion})`
                  : ''}
                . Compare os conteúdos antes de decidir.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="pm-dialog-close"
            aria-label="Fechar"
            disabled={busy}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>

        <div
          className="pm-dialog-body"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: 14,
            padding: '16px 20px'
          }}
        >
          <section
            style={{
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: 12,
              background: 'var(--bg-subtle, rgba(255,255,255,0.03))',
              display: 'flex',
              flexDirection: 'column',
              gap: 8
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Sua versão local</strong>
              <span style={{ fontSize: 11, opacity: 0.7 }}>{localText.length} caracteres</span>
            </div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{localTitle || '(Sem título)'}</div>
            <pre
              style={{
                margin: 0,
                maxHeight: 240,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                fontFamily: 'inherit',
                fontSize: 12.5,
                lineHeight: 1.5,
                padding: 10,
                borderRadius: 8,
                background: 'var(--bg-elevated, rgba(0,0,0,0.16))',
                border: '1px solid var(--border)'
              }}
            >
              {localText || '(Sem texto)'}
            </pre>
          </section>

          <section
            style={{
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: 12,
              background: 'var(--bg-subtle, rgba(255,255,255,0.03))',
              display: 'flex',
              flexDirection: 'column',
              gap: 8
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Versão atual no servidor</strong>
              <span style={{ fontSize: 11, opacity: 0.7 }}>
                {serverUpdated || `${serverPage.plainText.length} caracteres`}
              </span>
            </div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{serverPage.title || '(Sem título)'}</div>
            <pre
              style={{
                margin: 0,
                maxHeight: 240,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                fontFamily: 'inherit',
                fontSize: 12.5,
                lineHeight: 1.5,
                padding: 10,
                borderRadius: 8,
                background: 'var(--bg-elevated, rgba(0,0,0,0.16))',
                border: '1px solid var(--border)'
              }}
            >
              {serverPage.plainText || '(Sem texto)'}
            </pre>
          </section>
        </div>

        <footer
          className="pm-dialog-footer"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '12px 20px 18px'
          }}
        >
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            onClick={() => void onKeepServer()}
          >
            <Download size={15} />
            Usar versão do servidor
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void onSaveAsCopy()}
          >
            <Copy size={15} />
            Salvar minha versão como cópia
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => void onOverwriteServer()}
          >
            <Upload size={15} />
            Manter minha versão
          </button>
        </footer>
      </div>
    </Dialog>
  )
}
