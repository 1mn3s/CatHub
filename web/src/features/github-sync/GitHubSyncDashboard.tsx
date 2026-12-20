import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  History,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  Users,
  Wifi,
  X
} from 'lucide-react'
import { githubSyncAdapter } from './adapter'
import { GitHubSyncPreferences } from './GitHubSyncPreferences'
import type { SyncFolderOption } from './GitHubSyncPreferences'
import {
  GitHubSyncStatus,
  describeGitHubSyncState,
  formatSyncDate,
  formatSyncProgress
} from './GitHubSyncStatus'
import { maskClientId } from './helpers'
import {
  GITHUB_MANAGE_APPS_URL,
  GITHUB_MANAGE_INSTALLATIONS_URL
} from './types'
import type {
  GitHubProfilesResponse,
  GitHubTestConnectionResponse
} from './types'
import { useGitHubSync } from './useGitHubSync'
import type { WizardStepNumber } from './wizard/GitHubSyncWizard'

type Props = {
  folders: SyncFolderOption[]
  onOpenWizardAt: (step: WizardStepNumber) => void
}

function GitHubAvatar({
  username,
  avatarUrl
}: {
  username: string | null
  avatarUrl?: string | null
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const resolvedSrc =
    avatarUrl ||
    (username && typeof navigator !== 'undefined' && navigator.onLine
      ? `https://github.com/${encodeURIComponent(username)}.png?size=64`
      : null)

  useEffect(() => {
    setImgFailed(false)
  }, [resolvedSrc])

  const initials = (username || 'GH').slice(0, 2).toUpperCase()

  if (resolvedSrc && !imgFailed) {
    return (
      <img
        className="ghs-avatar-img"
        src={resolvedSrc}
        alt={username ? `Avatar de @${username}` : 'Avatar do GitHub'}
        width={36}
        height={36}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
      />
    )
  }

  return (
    <span className="ghs-avatar-fallback" aria-hidden="true">
      {initials}
    </span>
  )
}

export function GitHubSyncDashboard({ folders, onOpenWizardAt }: Props) {
  const {
    status,
    capabilities,
    paused,
    actionBusy,
    syncNow,
    cancelSync,
    pauseSync,
    resumeSync,
    testConnection,
    resetAppConfig,
    deleteAppConfig,
    updateConfig,
    disconnect,
    openConflicts
  } = useGitHubSync()

  const [testingConn, setTestingConn] = useState(false)
  const [connResult, setConnResult] = useState<{
    ok: boolean
    detail: string
    data?: GitHubTestConnectionResponse
  } | null>(null)

  const [manageOpen, setManageOpen] = useState(false)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const [removeCreds, setRemoveCreds] = useState(true)
  const [confirmResetApp, setConfirmResetApp] = useState(false)
  const [confirmDeleteApp, setConfirmDeleteApp] = useState(false)

  // Account profiles (loaded lazily when management section opens)
  const [profilesData, setProfilesData] = useState<GitHubProfilesResponse | null>(null)
  const [profilesLoading, setProfilesLoading] = useState(false)
  const [profilesError, setProfilesError] = useState<string | null>(null)
  const [switchingProfile, setSwitchingProfile] = useState(false)

  useEffect(() => {
    if (!manageOpen || !capabilities.profiles) return
    const ctrl = new AbortController()
    setProfilesLoading(true)
    setProfilesError(null)
    void githubSyncAdapter
      .listProfiles(ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setProfilesData(res)
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return
        setProfilesError(
          err instanceof Error ? err.message : 'Não foi possível carregar os perfis locais.'
        )
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setProfilesLoading(false)
      })
    return () => ctrl.abort()
  }, [manageOpen, capabilities.profiles])

  const handleTestConnection = useCallback(async () => {
    setTestingConn(true)
    setConnResult(null)
    try {
      const res = await testConnection()
      if (res.ok) {
        setConnResult({
          ok: true,
          detail: `Conexão validada com ${res.repository} (${res.branch}). Permissões confirmadas (Contents: escrita, Metadata: leitura). Nenhuma alteração foi escrita.`,
          data: res
        })
      } else {
        setConnResult({
          ok: false,
          detail:
            res.preview?.warnings?.[0] ||
            'O repositório respondeu, mas apresentou incompatibilidade na verificação.',
          data: res
        })
      }
    } catch (err) {
      setConnResult({
        ok: false,
        detail:
          err instanceof Error
            ? err.message
            : 'Não foi possível testar a conexão com o GitHub.'
      })
    } finally {
      setTestingConn(false)
    }
  }, [testConnection])

  const handleDisconnect = useCallback(async () => {
    const ok = await disconnect(removeCreds)
    if (ok) {
      setConfirmDisconnect(false)
      setManageOpen(false)
    }
  }, [disconnect, removeCreds])

  const handleResetApp = useCallback(async () => {
    try {
      await resetAppConfig()
      setConfirmResetApp(false)
      setManageOpen(false)
    } catch {
      /* Error feedback handled by provider */
    }
  }, [resetAppConfig])

  const handleDeleteApp = useCallback(async () => {
    try {
      await deleteAppConfig()
      setConfirmDeleteApp(false)
      setManageOpen(false)
    } catch {
      /* Error feedback handled by provider */
    }
  }, [deleteAppConfig])

  const handleCreateProfile = useCallback(async () => {
    setSwitchingProfile(true)
    setProfilesError(null)
    try {
      const res = await githubSyncAdapter.createProfile()
      if (res.reloadRequired) {
        window.location.reload()
      }
    } catch (err) {
      setProfilesError(
        err instanceof Error ? err.message : 'Não foi possível criar um novo perfil.'
      )
    } finally {
      setSwitchingProfile(false)
    }
  }, [])

  const handleSelectProfile = useCallback(async (profileId: string) => {
    setSwitchingProfile(true)
    setProfilesError(null)
    try {
      const res = await githubSyncAdapter.selectProfile(profileId)
      if (res.reloadRequired) {
        window.location.reload()
      }
    } catch (err) {
      setProfilesError(
        err instanceof Error ? err.message : 'Não foi possível trocar de perfil.'
      )
    } finally {
      setSwitchingProfile(false)
    }
  }, [])

  const presentation = describeGitHubSyncState(status)
  const pendingTotal = status.pendingUploads + status.pendingDownloads
  const isSyncing = status.state === 'syncing'
  const hasConflicts = status.conflicts > 0 || status.state === 'conflict'
  const isAuthErr = presentation.tone === 'auth-error'
  const repoUrl = status.repository ? `https://github.com/${status.repository}` : null
  const commitsUrl =
    status.repository && status.branch
      ? `https://github.com/${status.repository}/commits/${encodeURIComponent(status.branch)}`
      : repoUrl
  const installationUrl = status.setup?.installationUrl || GITHUB_MANAGE_INSTALLATIONS_URL
  const manageAppsUrl = status.setup?.manageAppsUrl || GITHUB_MANAGE_APPS_URL

  return (
    <div className="ghs-panel">
      <div className="ghs-card">
        {/* Identity & Status Header */}
        <div className="ghs-dash-head">
          <div className="ghs-identity">
            <GitHubAvatar username={status.username} avatarUrl={status.avatarUrl} />
            <div className="ghs-identity-meta">
              <div className="ghs-identity-row">
                <strong className="ghs-username">
                  {status.username ? `@${status.username}` : 'Conta GitHub'}
                </strong>
                <span className="ghs-privacy-tag">
                  <Lock size={11} aria-hidden="true" />
                  Privado
                </span>
              </div>
              <div className="ghs-repo-link-row">
                {repoUrl ? (
                  <a
                    className="ghs-repo-anchor"
                    href={repoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={status.repository || undefined}
                  >
                    <span>{status.repository}</span>
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                ) : (
                  <span>{status.repository || '—'}</span>
                )}
                {status.branch && <span className="ghs-branch-chip">{status.branch}</span>}
              </div>
            </div>
          </div>

          <GitHubSyncStatus status={status} />
        </div>

        {/* Real Metrics Grid (no fabricated data) */}
        <div className="ghs-meta-grid">
          <div className="ghs-meta-item">
            <span className="ghs-meta-label">Estado da conexão</span>
            <span className="ghs-meta-value">{presentation.label}</span>
          </div>
          <div className="ghs-meta-item">
            <span className="ghs-meta-label">Última sincronização</span>
            <span className="ghs-meta-value">{formatSyncDate(status.lastSyncAt)}</span>
          </div>
          <div className="ghs-meta-item">
            <span className="ghs-meta-label">Alterações pendentes</span>
            <span className="ghs-meta-value">
              {pendingTotal > 0 ? `${pendingTotal}` : 'Nenhuma'}
            </span>
          </div>
          {hasConflicts && (
            <div className="ghs-meta-item">
              <span className="ghs-meta-label">Conflitos</span>
              <span className="ghs-meta-value ghs-text-warn">{status.conflicts}</span>
            </div>
          )}
        </div>

        {/* Sync Progress */}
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

        {/* Contextual alerts */}
        {status.state === 'locked' && (
          <div className="ghs-callout is-warn">
            <Lock size={15} aria-hidden="true" />
            <div>
              <strong>Cofre local bloqueado</strong>
              <p>Desbloqueie o cofre para retomar a sincronização com o GitHub.</p>
            </div>
          </div>
        )}

        {paused && status.state !== 'locked' && (
          <div className="ghs-callout">
            <Pause size={15} aria-hidden="true" />
            <div>
              <strong>Sincronização pausada</strong>
              <p>
                Suas edições continuam sendo salvas localmente. Clique em{' '}
                <strong>Retomar sincronização</strong> quando quiser voltar a sincronizar.
              </p>
            </div>
          </div>
        )}

        {status.state === 'offline' && (
          <div className="ghs-callout is-warn">
            <Wifi size={15} aria-hidden="true" />
            <div>
              <strong>Modo offline</strong>
              <p>
                Sem conexão com a internet no momento. Suas notas continuam salvas neste
                dispositivo.
              </p>
            </div>
          </div>
        )}

        {isAuthErr && (
          <div className="ghs-callout is-error" role="alert">
            <KeyRound size={15} aria-hidden="true" />
            <div>
              <strong>Erro de autenticação</strong>
              <p>
                {status.error ||
                  'A autorização do GitHub expirou ou foi revogada. Reautorize este dispositivo para continuar sincronizando.'}
              </p>
              <div className="ghs-actions" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn primary sm"
                  onClick={() => onOpenWizardAt(6)}
                >
                  Reautorizar conta GitHub
                </button>
              </div>
            </div>
          </div>
        )}

        {!isAuthErr && status.error && status.state === 'error' && (
          <div className="ghs-callout is-error" role="alert">
            <AlertTriangle size={15} aria-hidden="true" />
            <div>
              <strong>Erro de sincronização</strong>
              <p>{status.error}</p>
            </div>
          </div>
        )}

        {hasConflicts && (
          <div className="ghs-callout is-warn" role="alert">
            <AlertTriangle size={15} aria-hidden="true" />
            <div>
              <strong>
                {status.conflicts === 1
                  ? '1 conflito aguardando revisão'
                  : `${status.conflicts} conflitos aguardando revisão`}
              </strong>
              <p>
                Uma ou mais notas foram alteradas em dispositivos diferentes. Escolha qual versão
                manter sem perder dados.
              </p>
              <div className="ghs-actions" style={{ marginTop: 8 }}>
                <button type="button" className="btn primary sm" onClick={openConflicts}>
                  Visualizar e resolver conflitos
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Primary Action Bar */}
        <div className="ghs-actions">
          {isSyncing ? (
            <button
              type="button"
              className="btn secondary"
              disabled={actionBusy}
              onClick={() => void cancelSync()}
            >
              <X size={14} aria-hidden="true" />
              <span>Cancelar sincronização</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={
                actionBusy ||
                status.state === 'locked' ||
                status.state === 'offline' ||
                isAuthErr
              }
              onClick={() => void syncNow(false)}
            >
              {actionBusy ? (
                <Loader2 size={14} className="spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={14} aria-hidden="true" />
              )}
              <span>Sincronizar agora</span>
            </button>
          )}

          {paused ? (
            <button
              type="button"
              className="btn secondary"
              disabled={actionBusy || status.state === 'locked'}
              onClick={() => void resumeSync()}
            >
              <Play size={14} aria-hidden="true" />
              <span>Retomar sincronização</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn secondary"
              disabled={actionBusy || status.state === 'locked'}
              onClick={() => void pauseSync()}
            >
              <Pause size={14} aria-hidden="true" />
              <span>Pausar sincronização</span>
            </button>
          )}

          <button
            type="button"
            className="btn secondary"
            disabled={testingConn || isSyncing || status.state === 'locked'}
            onClick={() => void handleTestConnection()}
          >
            {testingConn ? (
              <Loader2 size={14} className="spin" aria-hidden="true" />
            ) : (
              <Wifi size={14} aria-hidden="true" />
            )}
            <span>Testar conexão</span>
          </button>

          <button
            type="button"
            className={`btn secondary ${manageOpen ? 'is-active' : ''}`}
            aria-expanded={manageOpen}
            onClick={() => {
              setManageOpen((prev) => !prev)
              setConfirmDisconnect(false)
            }}
          >
            <Settings2 size={14} aria-hidden="true" />
            <span>Gerenciar integração</span>
            {manageOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>

          {!confirmDisconnect && (
            <button
              type="button"
              className="btn quiet danger-text"
              disabled={actionBusy || isSyncing}
              onClick={() => {
                setConfirmDisconnect(true)
                setManageOpen(false)
              }}
            >
              <LogOut size={14} aria-hidden="true" />
              <span>Desconectar</span>
            </button>
          )}
        </div>

        {/* Inline Test Connection Result */}
        {connResult && (
          <div
            className={`ghs-callout ${connResult.ok ? 'is-ok' : 'is-error'}`}
            role={connResult.ok ? 'status' : 'alert'}
          >
            {connResult.ok ? (
              <CheckCircle2 size={15} aria-hidden="true" />
            ) : (
              <AlertTriangle size={15} aria-hidden="true" />
            )}
            <div>
              <strong>{connResult.ok ? 'Teste de conexão aprovado' : 'Falha no teste de conexão'}</strong>
              <p>{connResult.detail}</p>
            </div>
          </div>
        )}

        {/* Disconnect Confirmation */}
        {confirmDisconnect && (
          <div className="ghs-confirm-box" role="region" aria-label="Confirmar desconexão">
            <div className="ghs-callout is-warn">
              <ShieldAlert size={16} aria-hidden="true" />
              <div>
                <strong>Desconectar GitHub Sync?</strong>
                <p>
                  A sincronização com <strong>{status.repository}</strong> será interrompida e o
                  CatHub voltará ao Modo Local. <strong>Seus dados locais não serão apagados.</strong>
                </p>
              </div>
            </div>
            <label className="ghs-folder-check">
              <input
                type="checkbox"
                checked={removeCreds}
                onChange={(e) => setRemoveCreds(e.target.checked)}
              />
              <span>Remover credenciais do GitHub armazenadas neste dispositivo</span>
            </label>
            <div className="ghs-actions">
              <button
                type="button"
                className="btn danger sm"
                disabled={actionBusy}
                onClick={() => void handleDisconnect()}
              >
                {actionBusy ? (
                  <Loader2 size={12} className="spin" aria-hidden="true" />
                ) : (
                  <Check size={12} aria-hidden="true" />
                )}
                <span>Confirmar desconexão</span>
              </button>
              <button
                type="button"
                className="btn secondary sm"
                disabled={actionBusy}
                onClick={() => setConfirmDisconnect(false)}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Manage Integration Section */}
        {manageOpen && (
          <div className="ghs-manage-panel">
            <hr className="ghs-divider" />
            <div className="ghs-manage-head">
              <strong>Integração GitHub App (BYOA)</strong>
              <span className="ghs-subtitle">
                Aplicativo: <code>{status.setup?.appSlug || '—'}</code> · Client ID:{' '}
                <code>{maskClientId(status.setup?.clientId)}</code>
              </span>
            </div>

            <div className="ghs-actions">
              <a
                className="btn secondary sm"
                href={installationUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={13} aria-hidden="true" />
                <span>Permissões no repositório</span>
              </a>
              <a
                className="btn secondary sm"
                href={manageAppsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={13} aria-hidden="true" />
                <span>Gerenciar Apps no GitHub</span>
              </a>
              <button
                type="button"
                className="btn secondary sm"
                disabled={actionBusy || isSyncing}
                onClick={() => onOpenWizardAt(3)}
              >
                Alterar GitHub App
              </button>
              <button
                type="button"
                className="btn secondary sm"
                disabled={actionBusy || isSyncing}
                onClick={() => {
                  setConfirmResetApp(true)
                  setConfirmDeleteApp(false)
                }}
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>Redefinir autorização</span>
              </button>
              <button
                type="button"
                className="btn quiet danger-text sm"
                disabled={actionBusy || isSyncing}
                onClick={() => {
                  setConfirmDeleteApp(true)
                  setConfirmResetApp(false)
                }}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>Remover configuração do App</span>
              </button>
            </div>

            {confirmResetApp && (
              <div className="ghs-confirm-box">
                <p className="ghs-note is-warning">
                  Redefinir a autorização revoga as credenciais locais e desconecta o repositório
                  atual, mantendo Client ID, slug e todas as suas notas locais intactas.
                </p>
                <div className="ghs-actions">
                  <button
                    type="button"
                    className="btn danger sm"
                    disabled={actionBusy}
                    onClick={() => void handleResetApp()}
                  >
                    Confirmar redefinição
                  </button>
                  <button
                    type="button"
                    className="btn secondary sm"
                    onClick={() => setConfirmResetApp(false)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {confirmDeleteApp && (
              <div className="ghs-confirm-box">
                <p className="ghs-note is-warning">
                  Remover a configuração apaga apenas o Client ID, o slug e as credenciais locais
                  deste dispositivo. Seu GitHub App, seu repositório no GitHub e suas notas locais
                  permanecem intactos.
                </p>
                <div className="ghs-actions">
                  <button
                    type="button"
                    className="btn danger sm"
                    disabled={actionBusy}
                    onClick={() => void handleDeleteApp()}
                  >
                    Confirmar remoção
                  </button>
                  <button
                    type="button"
                    className="btn secondary sm"
                    onClick={() => setConfirmDeleteApp(false)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {/* Local Profiles Switcher (Real Backend Contract) */}
            {capabilities.profiles && (
              <div className="ghs-profiles-box">
                <div className="ghs-manage-head">
                  <strong className="ghs-inline-value">
                    <Users size={14} aria-hidden="true" />
                    <span>Perfis locais de conta</span>
                  </strong>
                  <span className="ghs-subtitle">
                    Cada conta GitHub possui sua própria biblioteca e configuração isolada.
                  </span>
                </div>

                {profilesLoading ? (
                  <span className="ghs-inline-status">
                    <Loader2 size={13} className="spin" aria-hidden="true" />
                    <span>Carregando perfis…</span>
                  </span>
                ) : profilesError ? (
                  <p className="ghs-note is-error" role="alert">
                    {profilesError}
                  </p>
                ) : profilesData ? (
                  <div className="ghs-profiles-list">
                    {profilesData.profiles.map((prof) => {
                      const active = prof.id === profilesData.activeProfileId
                      return (
                        <div key={prof.id} className={`ghs-profile-row ${active ? 'is-active' : ''}`}>
                          <span className="ghs-inline-value">
                            <UserCheck size={13} aria-hidden="true" />
                            <strong>{prof.login ? `@${prof.login}` : prof.username || 'Perfil local'}</strong>
                            {active && <span className="ghs-branch-chip">Ativo</span>}
                          </span>
                          {!active && (
                            <button
                              type="button"
                              className="btn secondary sm"
                              disabled={switchingProfile}
                              onClick={() => void handleSelectProfile(prof.id)}
                            >
                              Alternar
                            </button>
                          )}
                        </div>
                      )
                    })}
                    <div className="ghs-actions">
                      <button
                        type="button"
                        className="btn secondary sm"
                        disabled={switchingProfile}
                        onClick={() => void handleCreateProfile()}
                      >
                        <Plus size={13} aria-hidden="true" />
                        <span>Novo perfil vazio para outra conta</span>
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sync History & Conflicts Expandable Section */}
      <details className="ghs-accordion">
        <summary>
          <span className="ghs-accordion-title">
            <History size={15} aria-hidden="true" />
            <span>Histórico de sincronização e conflitos</span>
          </span>
          {hasConflicts && <span className="ghs-pill-warn">{status.conflicts} conflito(s)</span>}
        </summary>
        <div className="ghs-accordion-body">
          <div className="ghs-history-summary">
            <div>
              <span className="ghs-meta-label">Última sincronização confirmada</span>
              <strong style={{ display: 'block', fontSize: 13 }}>
                {formatSyncDate(status.lastSyncAt)}
              </strong>
            </div>
            {commitsUrl && (
              <a
                className="btn secondary sm"
                href={commitsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={13} aria-hidden="true" />
                <span>Ver histórico de versões no GitHub</span>
              </a>
            )}
          </div>

          {!capabilities.syncHistory && (
            <p className="ghs-note">
              O registro detalhado de eventos de sincronização no aplicativo ainda aguarda suporte
              no backend (<code>GET /api/github-sync/history</code>). Enquanto isso, o histórico
              completo de versões pode ser consultado diretamente no seu repositório privado.
            </p>
          )}

          <div className="ghs-actions">
            <button type="button" className="btn secondary sm" onClick={openConflicts}>
              <AlertTriangle size={13} aria-hidden="true" />
              <span>
                {hasConflicts
                  ? `Revisar ${status.conflicts} conflito(s)`
                  : 'Verificar conflitos pendentes'}
              </span>
            </button>
          </div>
        </div>
      </details>

      {/* Advanced Settings Expandable Section */}
      <details className="ghs-accordion">
        <summary>
          <span className="ghs-accordion-title">
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>Configurações avançadas</span>
          </span>
          <span className="ghs-accordion-hint">
            {status.config.autoSync
              ? `Automática (${status.config.intervalMinutes} min)`
              : 'Manual'}
          </span>
        </summary>
        <div className="ghs-accordion-body">
          <GitHubSyncPreferences
            config={status.config}
            folders={folders}
            disabled={actionBusy || isSyncing}
            onSavePatch={updateConfig}
          />
        </div>
      </details>
    </div>
  )
}
