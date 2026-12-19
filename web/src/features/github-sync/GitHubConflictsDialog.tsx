import { useCallback, useEffect, useId, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import { listGitHubConflicts, resolveGitHubConflict } from './api'
import { formatSyncDate } from './GitHubSyncStatus'
import type { GitHubConflictItem, GitHubConflictResolution } from './types'
import { useGitHubSync } from './useGitHubSync'

type Props = {
  onClose: () => void
}

export function GitHubConflictsDialog({ onClose }: Props) {
  const titleId = useId()
  const { refreshStatus, refreshLibraryAfterSync } = useGitHubSync()
  const [conflicts, setConflicts] = useState<GitHubConflictItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [resolvingId, setResolvingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listGitHubConflicts()
      setConflicts(Array.isArray(res.conflicts) ? res.conflicts : [])
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível carregar os conflitos de sincronização.'
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleResolve = useCallback(
    async (id: string, resolution: GitHubConflictResolution) => {
      setResolvingId(id)
      setError(null)
      try {
        await resolveGitHubConflict(id, resolution)
        setConflicts((prev) => prev.filter((item) => item.id !== id))
        await refreshStatus({ silent: true })
        await refreshLibraryAfterSync()
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Não foi possível resolver este conflito.'
        )
      } finally {
        setResolvingId(null)
      }
    },
    [refreshStatus, refreshLibraryAfterSync]
  )

  return (
    <Dialog
      labelledBy={titleId}
      className="ghs-conflicts-dialog"
      busy={resolvingId !== null}
      onClose={onClose}
    >
      <div
        className="dialog-header"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}
      >
        <h3 id={titleId} className="ghs-title">
          <AlertTriangle size={16} aria-hidden="true" />
          Resolver conflitos
        </h3>
        <button type="button" className="btn ghost sm" onClick={onClose} aria-label="Fechar">
          <X size={16} />
        </button>
      </div>

      {error && (
        <p className="ghs-note is-error" role="alert" style={{ marginBottom: 10 }}>
          {error}
        </p>
      )}

      {loading ? (
        <p className="ghs-subtitle" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '12px 0' }}>
          <Loader2 size={15} className="spin" />
          Carregando conflitos…
        </p>
      ) : conflicts.length === 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="ghs-subtitle" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={15} aria-hidden="true" />
            Nenhum conflito pendente no momento.
          </p>
          <div className="ghs-actions">
            <button type="button" className="btn primary" onClick={onClose}>
              Concluir
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="ghs-subtitle">
            Escolha como resolver cada nota modificada em mais de um dispositivo.
          </p>
          <div className="ghs-conflict-list">
            {conflicts.map((item) => {
              const busy = resolvingId === item.id
              return (
                <div key={item.id} className="ghs-conflict-row">
                  <strong style={{ fontSize: 13.5 }}>{item.title || 'Nota sem título'}</strong>
                  <div className="ghs-conflict-meta">
                    <span>Local: {formatSyncDate(item.localUpdatedAt)}</span>
                    <span>GitHub: {formatSyncDate(item.remoteUpdatedAt)}</span>
                  </div>
                  <div className="ghs-actions">
                    <button
                      type="button"
                      className="btn ghost sm"
                      disabled={busy}
                      onClick={() => void handleResolve(item.id, 'local')}
                    >
                      Manter local
                    </button>
                    <button
                      type="button"
                      className="btn ghost sm"
                      disabled={busy}
                      onClick={() => void handleResolve(item.id, 'remote')}
                    >
                      Usar remota
                    </button>
                    <button
                      type="button"
                      className="btn primary sm"
                      disabled={busy}
                      onClick={() => void handleResolve(item.id, 'both')}
                    >
                      {busy && <Loader2 size={12} className="spin" />}
                      Manter ambas
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </Dialog>
  )
}

export function GitHubConflictsHost() {
  const { conflictsOpen, closeConflicts } = useGitHubSync()
  if (!conflictsOpen) return null
  return <GitHubConflictsDialog onClose={closeConflicts} />
}
