import { useEffect, useId, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  Pause,
  PauseCircle,
  Play,
  RefreshCw,
  Settings2,
  WifiOff,
  X
} from 'lucide-react'
import { formatSyncDate, isAuthError } from './helpers'
import type { GitHubSyncProgress, GitHubSyncStatusPayload, GitHubSyncUiTone } from './types'
import { useOptionalGitHubSync } from './useGitHubSync'

export { formatSyncDate }

export type SyncPresentation = {
  label: string
  compactLabel: string
  tone: GitHubSyncUiTone
  tooltip: string
}

const PHASE_LABELS: Record<string, string> = {
  prepare: 'Preparando',
  preparing: 'Preparando',
  fetch: 'Verificando',
  download: 'Baixando',
  pull: 'Recebendo',
  upload: 'Enviando',
  push: 'Enviando',
  images: 'Imagens',
  commit: 'Finalizando',
  merge: 'Mesclando',
  scan: 'Processando notas'
}

export function formatSyncProgress(progress: GitHubSyncProgress | null | undefined): string {
  if (!progress) return ''
  const phase = PHASE_LABELS[progress.phase.toLowerCase()] || progress.phase
  if (progress.total > 0) {
    return `${phase} (${progress.current}/${progress.total})`
  }
  return phase
}

export function describeGitHubSyncState(status: GitHubSyncStatusPayload): SyncPresentation {
  if (status.state === 'locked') {
    return {
      label: 'Cofre bloqueado',
      compactLabel: 'Cofre bloqueado',
      tone: 'locked',
      tooltip: 'Desbloqueie o cofre local para sincronizar suas notas com o GitHub.'
    }
  }

  // Not connected (or BYOA not yet configured) -> Modo Local
  if (!status.connected || status.state === 'disconnected') {
    return {
      label: 'Local',
      compactLabel: 'Local',
      tone: 'local',
      tooltip: 'Modo local ativo. Seus dados permanecem salvos neste dispositivo. Clique para ações rápidas ou configurar o GitHub Sync.'
    }
  }

  if (status.state === 'syncing') {
    const detail = formatSyncProgress(status.progress)
    return {
      label: detail ? `Sincronizando · ${detail}` : 'Sincronizando…',
      compactLabel: detail || 'Sincronizando…',
      tone: 'syncing',
      tooltip: `Sincronizando com ${status.repository || 'GitHub'}${detail ? ` (${detail})` : ''}.`
    }
  }

  if (status.state === 'offline') {
    return {
      label: 'Offline',
      compactLabel: 'Offline',
      tone: 'offline',
      tooltip: 'Sem conexão com o GitHub. Suas alterações continuam salvas neste dispositivo.'
    }
  }

  if (status.paused) {
    return {
      label: 'Pausado',
      compactLabel: 'Pausado',
      tone: 'paused',
      tooltip: `Sincronização com ${status.repository || 'GitHub'} pausada. Suas notas continuam salvas localmente.`
    }
  }

  if (status.state === 'conflict' || status.conflicts > 0) {
    const count = status.conflicts
    return {
      label: count > 0 ? `Conflito (${count})` : 'Conflito',
      compactLabel: count > 0 ? `Conflito (${count})` : 'Conflito',
      tone: 'conflict',
      tooltip: 'Há notas com conflito entre este dispositivo e o repositório GitHub. Clique para resolver.'
    }
  }

  if (!status.authenticated || (status.state === 'error' && isAuthError(status.errorCode, status.error))) {
    return {
      label: 'Erro de autenticação',
      compactLabel: 'Erro de autenticação',
      tone: 'auth-error',
      tooltip:
        status.error ||
        'A autorização do GitHub expirou ou precisa ser renovada. Clique para reautorizar.'
    }
  }

  if (status.state === 'error') {
    return {
      label: 'Erro de sincronização',
      compactLabel: 'Erro',
      tone: 'sync-error',
      tooltip: status.error || 'Não foi possível sincronizar com o GitHub. Clique para ver detalhes.'
    }
  }

  if (status.state === 'partial' || status.partial || (status.pendingNotes || 0) > 0) {
    return {
      label: `Sincronização parcial (${status.pendingNotes || 0} pendente(s))`,
      compactLabel: 'Sincronização parcial',
      tone: 'pending',
      tooltip: status.noteIssues?.[0]?.message || 'Há notas pendentes. Os originais locais foram preservados.'
    }
  }
  const pending = status.pendingUploads + status.pendingDownloads
  if (pending > 0) {
    return {
      label: `Alterações pendentes (${pending})`,
      compactLabel: `${pending} pendente(s)`,
      tone: 'pending',
      tooltip: `${status.pendingUploads} envio(s) e ${status.pendingDownloads} recebimento(s) aguardando sincronização com ${status.repository || 'GitHub'}.`
    }
  }

  return {
    label: 'Sincronizado',
    compactLabel: 'Sincronizado',
    tone: 'synced',
    tooltip: `${status.repository || 'GitHub'}${status.lastSyncAt ? ` · última sincronização em ${formatSyncDate(status.lastSyncAt)}` : ''}.`
  }
}

export function GitHubSyncStateIcon({
  tone,
  size = 14
}: {
  tone: SyncPresentation['tone']
  size?: number
}) {
  switch (tone) {
    case 'syncing':
      return <Loader2 size={size} className="spin" aria-hidden="true" />
    case 'synced':
      return <CheckCircle2 size={size} aria-hidden="true" />
    case 'pending':
      return <Cloud size={size} aria-hidden="true" />
    case 'offline':
      return <WifiOff size={size} aria-hidden="true" />
    case 'paused':
      return <PauseCircle size={size} aria-hidden="true" />
    case 'conflict':
    case 'sync-error':
      return <AlertTriangle size={size} aria-hidden="true" />
    case 'auth-error':
      return <KeyRound size={size} aria-hidden="true" />
    case 'locked':
      return <Lock size={size} aria-hidden="true" />
    case 'local':
    default:
      return <HardDrive size={size} aria-hidden="true" />
  }
}

export function GitHubSyncStatus({ status }: { status: GitHubSyncStatusPayload }) {
  const presentation = describeGitHubSyncState(status)
  return (
    <span
      className={`ghs-state-indicator is-${presentation.tone}`}
      title={presentation.tooltip}
      role="status"
      aria-live="polite"
    >
      <GitHubSyncStateIcon tone={presentation.tone} size={14} />
      <span>{presentation.label}</span>
    </span>
  )
}

export function GitHubSyncStatusMenu({
  status,
  onOpenSync
}: {
  status: GitHubSyncStatusPayload
  onOpenSync: () => void
}) {
  const githubSync = useOptionalGitHubSync()
  const [open, setOpen] = useState(false)
  const [openBelow, setOpenBelow] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  const presentation = describeGitHubSyncState(status)

  const toggleMenu = () => {
    setOpen((prev) => {
      if (!prev && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect()
        setOpenBelow(rect.top < 240)
      }
      return !prev
    })
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const pillToneClass =
    presentation.tone === 'sync-error' ||
    presentation.tone === 'auth-error' ||
    presentation.tone === 'conflict'
      ? 'is-error'
      : presentation.tone === 'pending' ||
          presentation.tone === 'syncing' ||
          presentation.tone === 'offline' ||
          presentation.tone === 'paused' ||
          presentation.tone === 'locked'
        ? 'is-pending'
        : presentation.tone === 'synced'
          ? 'is-ok'
          : ''

  const pendingTotal = status.pendingUploads + status.pendingDownloads
  const isSyncing = status.state === 'syncing'
  const isPaused = Boolean(githubSync?.paused || status.paused)
  const hasConflicts = status.conflicts > 0 || status.state === 'conflict'

  return (
    <div ref={containerRef} className="ghs-status-menu-wrap">
      <button
        ref={triggerRef}
        type="button"
        className={`data-status-pill ghs-global-trigger ${pillToneClass}`}
        title={presentation.tooltip}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={toggleMenu}
      >
        <GitHubSyncStateIcon tone={presentation.tone} size={13} />
        <span>{presentation.label}</span>
      </button>

      {open && (
        <div
          id={menuId}
          className={`ghs-status-popover ${openBelow ? 'is-below' : ''}`}
          role="menu"
          aria-label="Ações rápidas de sincronização"
        >
          <div className="ghs-popover-head">
            <GitHubSyncStatus status={status} />
            {status.connected && status.repository ? (
              <span className="ghs-popover-repo" title={status.repository}>
                <Lock size={11} aria-hidden="true" />
                <span>{status.repository}</span>
              </span>
            ) : (
              <span className="ghs-popover-sub">
                Modo local ativo · dados salvos neste dispositivo
              </span>
            )}
          </div>

          {status.connected && (
            <div className="ghs-popover-meta">
              {status.username && <span>Conta: @{status.username}</span>}
              <span>Última sincronização: {formatSyncDate(status.lastSyncAt)}</span>
              {pendingTotal > 0 && <span>Alterações pendentes: {pendingTotal}</span>}
              {status.error &&
                (presentation.tone === 'sync-error' || presentation.tone === 'auth-error') && (
                  <span className="ghs-popover-err">{status.error}</span>
                )}
            </div>
          )}

          <div className="ghs-popover-actions">
            {status.connected && githubSync ? (
              <>
                {isSyncing ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="ghs-popover-item"
                    disabled={githubSync.actionBusy}
                    onClick={() => {
                      setOpen(false)
                      void githubSync.cancelSync()
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                    <span>Cancelar sincronização</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className="ghs-popover-item"
                    disabled={
                      githubSync.actionBusy ||
                      status.state === 'locked' ||
                      status.state === 'offline' ||
                      presentation.tone === 'auth-error'
                    }
                    onClick={() => {
                      setOpen(false)
                      void githubSync.syncNow(false)
                    }}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Sincronizar agora</span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  className="ghs-popover-item"
                  disabled={githubSync.actionBusy || status.state === 'locked'}
                  onClick={() => {
                    setOpen(false)
                    if (isPaused) void githubSync.resumeSync()
                    else void githubSync.pauseSync()
                  }}
                >
                  {isPaused ? (
                    <>
                      <Play size={14} aria-hidden="true" />
                      <span>Retomar sincronização</span>
                    </>
                  ) : (
                    <>
                      <Pause size={14} aria-hidden="true" />
                      <span>Pausar sincronização</span>
                    </>
                  )}
                </button>

                {hasConflicts && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ghs-popover-item is-warn"
                    onClick={() => {
                      setOpen(false)
                      githubSync.openConflicts()
                    }}
                  >
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>Resolver conflitos ({status.conflicts})</span>
                  </button>
                )}
              </>
            ) : null}

            <button
              type="button"
              role="menuitem"
              className="ghs-popover-item"
              onClick={() => {
                setOpen(false)
                onOpenSync()
              }}
            >
              <Settings2 size={14} aria-hidden="true" />
              <span>
                {status.connected
                  ? 'Abrir configurações de sincronização'
                  : 'Configurar GitHub Sync'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function GitHubSyncHeaderButton() {
  const githubSync = useOptionalGitHubSync()
  if (!githubSync || !githubSync.status.available || !githubSync.status.connected) return null
  const busy = githubSync.actionBusy || githubSync.status.state === 'syncing'
  const disabled =
    busy ||
    githubSync.status.state === 'locked' ||
    githubSync.status.state === 'offline' ||
    !githubSync.status.authenticated
  return (
    <button
      type="button"
      className="icon-btn header-icon-btn"
      title={busy ? 'Sincronizando com o GitHub…' : 'Sincronizar notas agora'}
      aria-label="Sincronizar notas agora"
      disabled={disabled}
      onClick={() => void githubSync.syncNow(false)}
    >
      <RefreshCw size={20} className={busy ? 'spin' : ''} />
    </button>
  )
}
