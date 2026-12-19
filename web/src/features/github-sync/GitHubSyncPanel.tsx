import { useCallback, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Film,
  HardDrive,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Settings2,
  ShieldAlert,
  X
} from 'lucide-react'
import { GitHubAuthDialog } from './GitHubAuthDialog'
import { GitHubRepositoryPicker } from './GitHubRepositoryPicker'
import { GitHubSyncPreferences } from './GitHubSyncPreferences'
import type { SyncFolderOption } from './GitHubSyncPreferences'
import { GitHubSyncStatus, formatSyncDate, formatSyncProgress } from './GitHubSyncStatus'
import { useGitHubSync } from './useGitHubSync'
import './github-sync.css'

type Props = {
  folders: SyncFolderOption[]
}

export function GitHubSyncPanel({ folders }: Props) {
  const {
    status,
    loading,
    actionBusy,
    refreshStatus,
    syncNow,
    cancelSync,
    updateConfig,
    disconnect,
    openConflicts
  } = useGitHubSync()

  const [authOpen, setAuthOpen] = useState(false)
  const [showPrefs, setShowPrefs] = useState(false)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const [removeCreds, setRemoveCreds] = useState(true)

  const handleAuthorized = useCallback(async () => {
    setAuthOpen(false)
    await refreshStatus()
  }, [refreshStatus])

  const handleConnected = useCallback(async () => {
    await refreshStatus()
  }, [refreshStatus])

  const handleDisconnect = useCallback(async () => {
    const ok = await disconnect(removeCreds)
    if (ok) {
      setConfirmDisconnect(false)
      setShowPrefs(false)
    }
  }, [disconnect, removeCreds])

  // 1. Backend integration unavailable
  if (!status.available) {
    return (
      <div className="ghs-panel">
        <div className="ghs-card">
          <div className="ghs-header">
            <div className="ghs-title-group">
              <h3 className="ghs-title">Sincronização com GitHub</h3>
              <p className="ghs-subtitle">
                A integração com o GitHub não está disponível neste servidor no momento.
              </p>
            </div>
          </div>

          <p className="ghs-note">
            Suas notas e backups locais continuam funcionando normalmente neste dispositivo.
            {status.error ? ` Detalhe: ${status.error}` : ''}
          </p>

          <div className="ghs-actions">
            <button
              type="button"
              className="btn ghost sm"
              disabled={loading}
              onClick={() => void refreshStatus()}
            >
              <RefreshCw size={13} className={loading ? 'spin' : ''} />
              Verificar novamente
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 2. Disconnected (not authenticated yet)
  if (!status.authenticated) {
    return (
      <div className="ghs-panel">
        <div className="ghs-card">
          <div className="ghs-title-group">
            <h3 className="ghs-title">Sincronização com GitHub</h3>
            <p className="ghs-subtitle">
              Mantenha suas notas sincronizadas entre seus dispositivos usando um repositório privado
              do GitHub.
            </p>
          </div>

          {status.state === 'locked' && (
            <p className="ghs-note is-warning">
              O cofre local está bloqueado. Desbloqueie o cofre para conectar e sincronizar suas
              notas.
            </p>
          )}

          {status.error && status.state === 'error' && (
            <p className="ghs-note is-error" role="alert">
              {status.error}
            </p>
          )}

          <div className="ghs-actions">
            <button
              type="button"
              className="btn primary"
              disabled={loading || status.state === 'locked'}
              onClick={() => setAuthOpen(true)}
            >
              Conectar ao GitHub
            </button>
          </div>

          <ul className="ghs-points">
            <li>
              <HardDrive size={14} aria-hidden="true" />
              <span>Suas notas continuam disponíveis offline.</span>
            </li>
            <li>
              <Lock size={14} aria-hidden="true" />
              <span>Você controla o repositório.</span>
            </li>
            <li>
              <Film size={14} aria-hidden="true" />
              <span>Vídeos permanecem neste dispositivo.</span>
            </li>
          </ul>

          <p className="ghs-note" style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
            <ShieldAlert size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Um repositório privado limita o acesso à sua conta do GitHub, mas não equivale à
              criptografia de ponta a ponta.
            </span>
          </p>
        </div>

        {authOpen && (
          <GitHubAuthDialog
            onAuthorized={() => void handleAuthorized()}
            onClose={() => setAuthOpen(false)}
          />
        )}
      </div>
    )
  }

  // 3. Authenticated, choosing or creating repository
  if (!status.connected) {
    return (
      <div className="ghs-panel">
        <div className="ghs-card">
          <div className="ghs-header">
            <div className="ghs-title-group">
              <h3 className="ghs-title">Escolher repositório privado</h3>
              <p className="ghs-subtitle">
                Conectado como <strong>{status.username ? `@${status.username}` : 'GitHub'}</strong>.
                Selecione ou crie o repositório privado que armazenará suas notas.
              </p>
            </div>
            <button
              type="button"
              className="btn ghost sm"
              disabled={actionBusy}
              onClick={() => void disconnect(true)}
            >
              <LogOut size={13} />
              Desconectar conta
            </button>
          </div>

          <GitHubRepositoryPicker onConnected={handleConnected} />
        </div>
      </div>
    )
  }

  // 4. Connected state
  const pendingTotal = status.pendingUploads + status.pendingDownloads
  const isSyncing = status.state === 'syncing'
  const hasConflicts = status.conflicts > 0 || status.state === 'conflict'
  const repoUrl = status.repository ? `https://github.com/${status.repository}` : null

  return (
    <div className="ghs-panel">
      <div className="ghs-card">
        <div className="ghs-header">
          <div className="ghs-title-group">
            <h3 className="ghs-title">Sincronização com GitHub</h3>
            <GitHubSyncStatus status={status} />
          </div>
        </div>

        <div className="ghs-meta-grid">
          <div className="ghs-meta-item">
            <span className="ghs-meta-label">Conta GitHub</span>
            <span className="ghs-meta-value">
              {status.username ? `@${status.username}` : 'Conectada'}
            </span>
          </div>
          <div className="ghs-meta-item">
            <span className="ghs-meta-label">Repositório</span>
            <span className="ghs-meta-value" title={status.repository || undefined}>
              <Lock size={12} aria-hidden="true" />
              {status.repository || '—'}
            </span>
          </div>
          <div className="ghs-meta-item">
            <span className="ghs-meta-label">Privacidade</span>
            <span className="ghs-meta-value">Privado</span>
          </div>
          <div className="ghs-meta-item">
            <span className="ghs-meta-label">Última sincronização</span>
            <span className="ghs-meta-value">{formatSyncDate(status.lastSyncAt)}</span>
          </div>
          {pendingTotal > 0 && (
            <div className="ghs-meta-item">
              <span className="ghs-meta-label">Alterações pendentes</span>
              <span className="ghs-meta-value">{pendingTotal}</span>
            </div>
          )}
          {hasConflicts && (
            <div className="ghs-meta-item">
              <span className="ghs-meta-label">Conflitos</span>
              <span className="ghs-meta-value" style={{ color: 'var(--warn, #d97706)' }}>
                {status.conflicts}
              </span>
            </div>
          )}
        </div>

        {isSyncing && status.progress && (
          <div className="ghs-progress" role="status" aria-live="polite">
            <div className="ghs-progress-row">
              <span>{formatSyncProgress(status.progress)}</span>
              {status.progress.total > 0 && (
                <span>
                  {Math.min(
                    100,
                    Math.round((status.progress.current / status.progress.total) * 100)
                  )}
                  %
                </span>
              )}
            </div>
            <progress
              max={Math.max(1, status.progress.total)}
              value={Math.min(status.progress.current, Math.max(1, status.progress.total))}
            />
          </div>
        )}

        {status.state === 'locked' && (
          <p className="ghs-note is-warning">
            O cofre está bloqueado. Desbloqueie o cofre local para retomar a sincronização.
          </p>
        )}

        {status.state === 'offline' && (
          <p className="ghs-note is-warning">
            Sem conexão com a internet. Suas alterações continuam salvas neste dispositivo e serão
            enviadas quando a conexão retornar.
          </p>
        )}

        {status.error && status.state === 'error' && (
          <p className="ghs-note is-error" role="alert">
            {status.error}
          </p>
        )}

        <div className="ghs-actions">
          {isSyncing ? (
            <button
              type="button"
              className="btn ghost"
              disabled={actionBusy}
              onClick={() => void cancelSync()}
            >
              <X size={14} />
              Cancelar
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={actionBusy || status.state === 'locked' || status.state === 'offline'}
              onClick={() => void syncNow(false)}
            >
              {actionBusy ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              Sincronizar agora
            </button>
          )}

          {hasConflicts && (
            <button type="button" className="btn ghost" onClick={openConflicts}>
              <AlertTriangle size={14} />
              Resolver conflitos
            </button>
          )}

          {repoUrl && (
            <a
              className="btn ghost"
              href={repoUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink size={14} />
              Abrir repositório
            </a>
          )}

          <button
            type="button"
            className="btn ghost"
            aria-expanded={showPrefs}
            onClick={() => setShowPrefs((prev) => !prev)}
          >
            <Settings2 size={14} />
            Configurar sincronização
            {showPrefs ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>

          {!confirmDisconnect && (
            <button
              type="button"
              className="btn ghost"
              disabled={actionBusy || isSyncing}
              onClick={() => setConfirmDisconnect(true)}
            >
              <LogOut size={14} />
              Desconectar
            </button>
          )}
        </div>

        {confirmDisconnect && (
          <div className="ghs-note is-warning" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span>
              Desconectar interrompe a sincronização com <strong>{status.repository}</strong>. Suas
              notas locais permanecem intactas neste dispositivo.
            </span>
            <label className="ghs-folder-check">
              <input
                type="checkbox"
                checked={removeCreds}
                onChange={(e) => setRemoveCreds(e.target.checked)}
              />
              <span>Remover credenciais do GitHub deste dispositivo</span>
            </label>
            <div className="ghs-actions">
              <button
                type="button"
                className="btn danger sm"
                disabled={actionBusy}
                onClick={() => void handleDisconnect()}
              >
                {actionBusy ? <Loader2 size={12} className="spin" /> : <Check size={12} />}
                Confirmar desconexão
              </button>
              <button
                type="button"
                className="btn ghost sm"
                disabled={actionBusy}
                onClick={() => setConfirmDisconnect(false)}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {showPrefs && (
          <>
            <hr className="ghs-divider" />
            <GitHubSyncPreferences
              config={status.config}
              folders={folders}
              disabled={actionBusy || isSyncing}
              onSavePatch={updateConfig}
            />
          </>
        )}
      </div>
    </div>
  )
}
