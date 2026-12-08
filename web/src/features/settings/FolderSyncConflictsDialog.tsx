import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, Copy, RotateCcw, X } from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'

export type SyncConflictItem = {
  revisionId: string
  pageId: string
  conflictTitle: string
  conflictPlainText: string
  conflictCreatedAt: string
  currentTitle: string
  currentPlainText: string
  currentUpdatedAt: string
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date)
}

function diffLines(currentText: string, conflictText: string) {
  const cur = currentText.split('\n')
  const conf = conflictText.split('\n')
  const curSet = new Set(cur.map((l) => l.trim()).filter(Boolean))
  const confSet = new Set(conf.map((l) => l.trim()).filter(Boolean))
  return {
    current: cur.map((line) => ({
      line,
      changed: line.trim().length > 0 && !confSet.has(line.trim())
    })),
    conflict: conf.map((line) => ({
      line,
      changed: line.trim().length > 0 && !curSet.has(line.trim())
    }))
  }
}

export function FolderSyncConflictsDialog({
  onClose,
  onResolved
}: {
  onClose: () => void
  onResolved: () => void
}) {
  const [items, setItems] = useState<SyncConflictItem[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const data = await api<{ conflicts: SyncConflictItem[] }>('/folder-sync/conflicts')
      setItems(data.conflicts)
      setSelectedId((prev) =>
        prev && data.conflicts.some((c) => c.revisionId === prev)
          ? prev
          : (data.conflicts[0]?.revisionId ?? null)
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar os conflitos.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const active = useMemo(
    () => items.find((item) => item.revisionId === selectedId) ?? items[0] ?? null,
    [items, selectedId]
  )

  const lines = useMemo(
    () => (active ? diffLines(active.currentPlainText, active.conflictPlainText) : null),
    [active]
  )

  async function resolve(action: 'keep-current' | 'restore-conflict' | 'save-as-copy') {
    if (!active) return
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      await api(`/folder-sync/conflicts/${encodeURIComponent(active.revisionId)}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ action })
      })
      const msg =
        action === 'restore-conflict'
          ? 'Versão do conflito restaurada. A versão anterior foi preservada no histórico.'
          : action === 'save-as-copy'
            ? 'Versão do conflito salva como nova nota na biblioteca.'
            : 'Versão atual mantida e conflito marcado como resolvido.'
      setFeedback(msg)
      onResolved()
      window.dispatchEvent(new Event('cathub:folder-synced'))
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível resolver este conflito.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      className="pm-dialog"
      labelledBy="folder-sync-conflicts-title"
      busy={busy}
      onClose={onClose}
    >
      <div style={{ maxWidth: 880, width: '100%' }}>
        <header className="pm-dialog-header is-danger">
          <div className="pm-dialog-title-wrap">
            <div className="pm-dialog-icon is-danger">
              <AlertTriangle size={20} />
            </div>
            <div className="pm-dialog-title-text">
              <h2 id="folder-sync-conflicts-title">Comparar e recuperar conflitos</h2>
              <p>
                Edições feitas offline em dois computadores foram preservadas. Compare lado a lado e
                escolha qual versão manter ou recuperar.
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

        <div className="pm-dialog-body" style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {loading && <p role="status">Carregando conflitos…</p>}
          {!loading && items.length === 0 && (
            <p role="status">Nenhum conflito pendente de revisão.</p>
          )}

          {items.length > 1 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} role="tablist" aria-label="Notas com conflito">
              {items.map((item) => (
                <button
                  key={item.revisionId}
                  type="button"
                  role="tab"
                  aria-selected={active?.revisionId === item.revisionId}
                  className={`btn ${active?.revisionId === item.revisionId ? 'primary' : 'secondary'}`}
                  onClick={() => setSelectedId(item.revisionId)}
                >
                  {item.currentTitle || '(Sem título)'}
                </button>
              ))}
            </div>
          )}

          {active && lines && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: 14
              }}
            >
              <section
                aria-label="Versão atual"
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
                  <strong style={{ fontSize: 13 }}>Versão atual exibida</strong>
                  <span style={{ fontSize: 11, opacity: 0.7 }}>
                    {formatDate(active.currentUpdatedAt)} · {active.currentPlainText.length} caracteres
                  </span>
                </div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{active.currentTitle || '(Sem título)'}</div>
                <div
                  style={{
                    maxHeight: 260,
                    overflow: 'auto',
                    fontSize: 12.5,
                    lineHeight: 1.5,
                    padding: 10,
                    borderRadius: 8,
                    background: 'var(--bg-elevated, rgba(0,0,0,0.16))',
                    border: '1px solid var(--border)',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word'
                  }}
                >
                  {active.currentPlainText
                    ? lines.current.map((entry, idx) => (
                        <div
                          key={idx}
                          style={
                            entry.changed
                              ? {
                                  background: 'rgba(34, 197, 94, 0.14)',
                                  borderRadius: 4,
                                  padding: '1px 4px',
                                  margin: '1px -4px'
                                }
                              : undefined
                          }
                        >
                          {entry.line || '\u00A0'}
                        </div>
                      ))
                    : '(Sem texto)'}
                </div>
              </section>

              <section
                aria-label="Versão preservada do conflito"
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
                  <strong style={{ fontSize: 13 }}>Versão preservada (conflito)</strong>
                  <span style={{ fontSize: 11, opacity: 0.7 }}>
                    {formatDate(active.conflictCreatedAt)} · {active.conflictPlainText.length} caracteres
                  </span>
                </div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{active.conflictTitle || '(Sem título)'}</div>
                <div
                  style={{
                    maxHeight: 260,
                    overflow: 'auto',
                    fontSize: 12.5,
                    lineHeight: 1.5,
                    padding: 10,
                    borderRadius: 8,
                    background: 'var(--bg-elevated, rgba(0,0,0,0.16))',
                    border: '1px solid var(--border)',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word'
                  }}
                >
                  {active.conflictPlainText
                    ? lines.conflict.map((entry, idx) => (
                        <div
                          key={idx}
                          style={
                            entry.changed
                              ? {
                                  background: 'rgba(245, 158, 11, 0.18)',
                                  borderRadius: 4,
                                  padding: '1px 4px',
                                  margin: '1px -4px'
                                }
                              : undefined
                          }
                        >
                          {entry.line || '\u00A0'}
                        </div>
                      ))
                    : '(Sem texto)'}
                </div>
              </section>
            </div>
          )}

          {error && <p role="alert">{error}</p>}
          {feedback && <p role="status">{feedback}</p>}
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
          {active ? (
            <>
              <button
                type="button"
                className="btn ghost"
                disabled={busy}
                onClick={() => void resolve('keep-current')}
              >
                <Check size={15} />
                Manter versão atual
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => void resolve('save-as-copy')}
              >
                <Copy size={15} />
                Salvar conflito como cópia
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={() => void resolve('restore-conflict')}
              >
                <RotateCcw size={15} />
                Restaurar versão do conflito
              </button>
            </>
          ) : (
            <button type="button" className="btn primary" onClick={onClose}>
              Concluir
            </button>
          )}
        </footer>
      </div>
    </Dialog>
  )
}
