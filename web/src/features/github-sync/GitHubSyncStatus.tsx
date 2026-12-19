import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Loader2,
  Lock,
  RefreshCw,
  WifiOff
} from 'lucide-react'
import type { GitHubSyncProgress, GitHubSyncStatusPayload } from './types'
import { useOptionalGitHubSync } from './useGitHubSync'

export type SyncPresentation = {
  label: string
  compactLabel: string
  tone: 'neutral' | 'ok' | 'pending' | 'syncing' | 'conflict' | 'error' | 'locked' | 'offline'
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
  merge: 'Mesclando'
}

export function formatSyncProgress(progress: GitHubSyncProgress | null | undefined): string {
  if (!progress) return ''
  const phase = PHASE_LABELS[progress.phase.toLowerCase()] || progress.phase
  if (progress.total > 0) {
    return `${phase} (${progress.current}/${progress.total})`
  }
  return phase
}

export function formatSyncDate(iso: string | null | undefined): string {
  if (!iso) return 'Nunca sincronizado'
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

export function describeGitHubSyncState(status: GitHubSyncStatusPayload): SyncPresentation {
  if (!status.available) {
    return {
      label: 'Sincronização indisponível',
      compactLabel: 'Indisponível',
      tone: 'neutral',
      tooltip: 'A integração com o GitHub não está disponível neste servidor. Suas notas continuam salvas localmente.'
    }
  }

  if (status.state === 'locked') {
    return {
      label: 'Cofre bloqueado',
      compactLabel: 'Cofre bloqueado',
      tone: 'locked',
      tooltip: 'Desbloqueie o cofre local para sincronizar suas notas com o GitHub.'
    }
  }

  if (!status.connected || status.state === 'disconnected') {
    return {
      label: 'Desconectado',
      compactLabel: 'Desconectado',
      tone: 'neutral',
      tooltip: 'Sincronização com GitHub desativada. Clique para conectar um repositório privado.'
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

  if (status.state === 'conflict' || status.conflicts > 0) {
    const count = status.conflicts
    return {
      label: count > 0 ? `Conflitos (${count})` : 'Conflitos',
      compactLabel: count > 0 ? `Conflitos (${count})` : 'Conflitos',
      tone: 'conflict',
      tooltip: 'Há notas com conflito entre este dispositivo e o repositório GitHub. Clique para resolver.'
    }
  }

  if (status.state === 'error') {
    return {
      label: 'Erro na sincronização',
      compactLabel: 'Erro',
      tone: 'error',
      tooltip: status.error || 'Não foi possível sincronizar com o GitHub. Clique para ver detalhes.'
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
    tone: 'ok',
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
    case 'ok':
      return <CheckCircle2 size={size} aria-hidden="true" />
    case 'pending':
      return <Cloud size={size} aria-hidden="true" />
    case 'offline':
      return <WifiOff size={size} aria-hidden="true" />
    case 'conflict':
    case 'error':
      return <AlertTriangle size={size} aria-hidden="true" />
    case 'locked':
      return <Lock size={size} aria-hidden="true" />
    default:
      return <CloudOff size={size} aria-hidden="true" />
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

export function GitHubSyncHeaderButton() {
  const githubSync = useOptionalGitHubSync()
  if (!githubSync || !githubSync.status.available || !githubSync.status.connected) return null
  const busy = githubSync.actionBusy || githubSync.status.state === 'syncing'
  const disabled = busy || githubSync.status.state === 'locked' || githubSync.status.state === 'offline'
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
