import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HardDrive,
  Loader2,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react'
import { api } from '../api'
import {
  GitHubSyncStateIcon,
  describeGitHubSyncState
} from '../features/github-sync/GitHubSyncStatus'
import { UNAVAILABLE_GITHUB_SYNC_STATUS } from '../features/github-sync/types'
import { useOptionalGitHubSync } from '../features/github-sync/useGitHubSync'

export type LocalSaveState = 'saved' | 'saving' | 'error'

type MirrorSummary = {
  safety?: {
    configured: boolean
    lastVerifiedAt: string | null
  }
}

function shortDate(iso: string | null | undefined): string {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export function DataStatusBar({
  saveState,
  refreshTrigger,
  onOpenSync,
  onOpenBackup
}: {
  saveState: LocalSaveState
  refreshTrigger?: number | string
  onOpenSync: () => void
  onOpenBackup: () => void
}) {
  const githubSync = useOptionalGitHubSync()
  const [lastVerifiedBackup, setLastVerifiedBackup] = useState<string | null>(null)
  const [backupConfigured, setBackupConfigured] = useState(false)
  const [mobileExpanded, setMobileExpanded] = useState(false)

  const refreshBackup = useCallback(async () => {
    try {
      const mirrorRes = await api<MirrorSummary>('/backup/mirror').catch(() => null)
      if (mirrorRes?.safety) {
        setBackupConfigured(Boolean(mirrorRes.safety.configured))
        setLastVerifiedBackup(mirrorRes.safety.lastVerifiedAt || null)
      }
    } catch {
      /* non-critical status indicator */
    }
  }, [])

  useEffect(() => {
    void refreshBackup()
  }, [refreshBackup, refreshTrigger])

  const syncStatus = githubSync?.status ?? { ...UNAVAILABLE_GITHUB_SYNC_STATUS, available: true }
  const presentation = describeGitHubSyncState(syncStatus)
  const isSyncAttention =
    presentation.tone === 'error' ||
    presentation.tone === 'conflict' ||
    presentation.tone === 'locked'
  const isSyncPending =
    presentation.tone === 'pending' ||
    presentation.tone === 'syncing' ||
    presentation.tone === 'offline'

  const compactSaveLabel =
    saveState === 'saving' ? 'Salvando…' : saveState === 'error' ? 'Erro ao salvar' : 'Salvo'

  const syncPillToneClass =
    presentation.tone === 'error' || presentation.tone === 'conflict'
      ? 'is-error'
      : isSyncPending || presentation.tone === 'locked'
        ? 'is-pending'
        : presentation.tone === 'ok'
          ? 'is-ok'
          : ''

  return (
    <div
      className={`data-status-bar ${mobileExpanded ? 'is-mobile-expanded' : ''}`}
      role="status"
      aria-label="Estado dos dados"
    >
      <button
        type="button"
        className={`data-status-mobile-summary ${saveState === 'error' || isSyncAttention ? 'is-error' : isSyncPending ? 'is-pending' : ''}`}
        aria-expanded={mobileExpanded}
        onClick={() => setMobileExpanded((v) => !v)}
      >
        <span className="data-status-mobile-summary-text">
          {saveState === 'saving' ? (
            <Loader2 size={13} className="spin" aria-hidden="true" />
          ) : saveState === 'error' ? (
            <ShieldAlert size={13} aria-hidden="true" />
          ) : (
            <HardDrive size={13} aria-hidden="true" />
          )}
          <strong>{compactSaveLabel}</strong>
          <span aria-hidden="true">·</span>
          <span>{presentation.compactLabel}</span>
        </span>
        <span className="data-status-mobile-toggle">
          {mobileExpanded ? 'Ocultar' : 'Detalhes'}
          {mobileExpanded ? (
            <ChevronUp size={14} aria-hidden="true" />
          ) : (
            <ChevronDown size={14} aria-hidden="true" />
          )}
        </span>
      </button>

      <div className="data-status-pills">
        <span
          className={`data-status-pill is-${saveState}`}
          title="Indica se as alterações atuais já foram gravadas no banco local deste computador."
        >
          {saveState === 'saving' ? (
            <Loader2 size={13} className="spin" aria-hidden="true" />
          ) : saveState === 'error' ? (
            <ShieldAlert size={13} aria-hidden="true" />
          ) : (
            <HardDrive size={13} aria-hidden="true" />
          )}
          <span>
            {saveState === 'saving'
              ? 'Salvando neste dispositivo…'
              : saveState === 'error'
                ? 'Erro ao salvar neste dispositivo'
                : 'Salvo neste dispositivo'}
          </span>
        </span>

        <button
          type="button"
          className={`data-status-pill ${syncPillToneClass}`}
          title={presentation.tooltip}
          onClick={onOpenSync}
        >
          <GitHubSyncStateIcon tone={presentation.tone} size={13} />
          <span>{presentation.label}</span>
        </button>

        <button
          type="button"
          className={`data-status-pill ${lastVerifiedBackup ? 'is-ok' : ''}`}
          title="Data da última cópia de backup verificada com integridade (SHA-256) na pasta de backup."
          onClick={onOpenBackup}
        >
          {lastVerifiedBackup ? (
            <ShieldCheck size={13} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={13} aria-hidden="true" />
          )}
          <span>
            {lastVerifiedBackup
              ? `Último backup verificado: ${shortDate(lastVerifiedBackup)}`
              : backupConfigured
                ? 'Backup ainda não verificado'
                : 'Sem backup verificado'}
          </span>
        </button>
      </div>
    </div>
  )
}
