import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  FolderSync,
  HardDrive,
  Loader2,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react'
import { api } from '../api'

export type LocalSaveState = 'saved' | 'saving' | 'error'

type SyncSummary = {
  role: 'off' | 'client' | 'server'
  pendingChanges?: number
  lastSyncAt: string | null
  lastSyncStatus: string
}

type FolderSyncSummary = {
  connected: boolean
  targetDir: string
  autoSyncEnabled: boolean
  pendingChanges: number
  lastSyncAt: string | null
  lastStatus: string
}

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
  const [syncInfo, setSyncInfo] = useState<SyncSummary | null>(null)
  const [folderInfo, setFolderInfo] = useState<FolderSyncSummary | null>(null)
  const [lastVerifiedBackup, setLastVerifiedBackup] = useState<string | null>(null)
  const [backupConfigured, setBackupConfigured] = useState(false)
  const [mobileExpanded, setMobileExpanded] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const [syncRes, folderRes, mirrorRes] = await Promise.all([
        api<SyncSummary>('/sync/status').catch(() => null),
        api<FolderSyncSummary>('/folder-sync/status').catch(() => null),
        api<MirrorSummary>('/backup/mirror').catch(() => null)
      ])
      if (syncRes) setSyncInfo(syncRes)
      if (folderRes) setFolderInfo(folderRes)
      if (mirrorRes?.safety) {
        setBackupConfigured(Boolean(mirrorRes.safety.configured))
        setLastVerifiedBackup(mirrorRes.safety.lastVerifiedAt || null)
      }
    } catch {
      /* non-critical status indicator */
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh, refreshTrigger])

  useEffect(() => {
    const onConfigChanged = () => void refresh()
    window.addEventListener('cathub:sync-config-changed', onConfigChanged)
    window.addEventListener('cathub:folder-synced', onConfigChanged)
    return () => {
      window.removeEventListener('cathub:sync-config-changed', onConfigChanged)
      window.removeEventListener('cathub:folder-synced', onConfigChanged)
    }
  }, [refresh])

  const folderConnected = Boolean(folderInfo?.connected)
  const folderPending = folderConnected ? (folderInfo?.pendingChanges ?? 0) : 0
  const lanPending = syncInfo?.role === 'client' ? (syncInfo.pendingChanges ?? 0) : 0
  const pending = folderConnected ? folderPending : lanPending
  const syncActive = folderConnected || syncInfo?.role === 'client' || syncInfo?.role === 'server'
  const folderError =
    folderConnected && ['error', 'password-required'].includes(folderInfo?.lastStatus || '')
  const syncLabel = folderConnected
    ? folderError
      ? 'Pasta: precisa de atenção'
      : folderInfo?.lastStatus === 'waiting'
        ? 'Aguardando arquivos na pasta'
        : folderPending > 0
          ? `Pasta: ${folderPending} pendente(s)`
          : !folderInfo?.lastSyncAt
            ? 'Pasta: aguardando sincronização'
            : !folderInfo.autoSyncEnabled
              ? 'Pasta: automática pausada'
              : 'Arquivos atualizados na pasta'
    : syncInfo?.role === 'client'
      ? lanPending > 0
        ? `${lanPending} pendente(s) de sincronização`
        : 'Sincronizado com servidor'
      : syncInfo?.role === 'server'
        ? 'Servidor de sincronização ativo'
        : 'Sincronização entre dispositivos desativada'
  const syncTooltip = folderConnected
    ? `${folderInfo?.targetDir || 'Pasta conectada'}${folderInfo?.lastSyncAt ? ` · última troca com a pasta: ${shortDate(folderInfo.lastSyncAt)}` : ''}. O Drive, OneDrive ou Syncthing gerencia a transferência entre dispositivos. Clique para gerenciar.`
    : 'Indica se há notas modificadas ou excluídas aguardando envio para outro dispositivo.'

  const compactSaveLabel =
    saveState === 'saving' ? 'Salvando…' : saveState === 'error' ? 'Erro ao salvar' : 'Salvo'
  const compactSyncLabel = folderConnected
    ? folderError
      ? 'Atenção na pasta'
      : folderPending > 0
        ? `${folderPending} pendente(s)`
        : 'Pasta conectada'
    : syncActive
      ? pending > 0
        ? `${pending} pendente(s)`
        : 'Sincronizado'
      : 'Local'

  return (
    <div
      className={`data-status-bar ${mobileExpanded ? 'is-mobile-expanded' : ''}`}
      role="status"
      aria-label="Estado dos dados"
    >
      <button
        type="button"
        className={`data-status-mobile-summary ${saveState === 'error' || folderError ? 'is-error' : pending > 0 ? 'is-pending' : ''}`}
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
          <span>{compactSyncLabel}</span>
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
          className={`data-status-pill ${folderError ? 'is-error' : pending > 0 ? 'is-pending' : folderConnected && folderInfo?.lastStatus === 'ok' ? 'is-ok' : ''}`}
          title={syncTooltip}
          onClick={onOpenSync}
        >
          {folderConnected ? (
            <FolderSync size={13} aria-hidden="true" />
          ) : syncActive ? (
            <Cloud size={13} aria-hidden="true" />
          ) : (
            <CloudOff size={13} aria-hidden="true" />
          )}
          <span>{syncLabel}</span>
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
