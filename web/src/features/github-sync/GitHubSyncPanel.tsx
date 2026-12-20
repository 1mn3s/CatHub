import { lazy, Suspense, useCallback, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  HardDrive,
  History,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  WifiOff
} from 'lucide-react'
import { LoadingState } from '../../components/LoadingState'
import { GitHubSyncDashboard } from './GitHubSyncDashboard'
import type { SyncFolderOption } from './GitHubSyncPreferences'
import { useGitHubSync } from './useGitHubSync'
import type { WizardStepNumber } from './wizard/GitHubSyncWizard'
import './github-sync.css'

const GitHubSyncWizard = lazy(() =>
  import('./wizard/GitHubSyncWizard').then((m) => ({ default: m.GitHubSyncWizard }))
)

type Props = {
  folders: SyncFolderOption[]
}

export function GitHubSyncPanel({ folders }: Props) {
  const { status, loading, refreshStatus } = useGitHubSync()
  const [wizardOpen, setWizardOpen] = useState(false)
  const [wizardInitialStep, setWizardInitialStep] = useState<WizardStepNumber>(1)

  const openWizardAt = useCallback((step: WizardStepNumber) => {
    setWizardInitialStep(step)
    setWizardOpen(true)
  }, [])

  const handleWizardCompleted = useCallback(async () => {
    setWizardOpen(false)
    await refreshStatus()
  }, [refreshStatus])

  // Lazy-loaded 8-step setup wizard
  if (wizardOpen) {
    return (
      <div className="ghs-panel">
        <Suspense fallback={<LoadingState label="Carregando assistente de configuração…" />}>
          <GitHubSyncWizard
            initialStep={wizardInitialStep}
            onClose={() => setWizardOpen(false)}
            onCompleted={handleWizardCompleted}
          />
        </Suspense>
      </div>
    )
  }

  // Connected state -> compact post-configuration dashboard
  if (status.connected) {
    return <GitHubSyncDashboard folders={folders} onOpenWizardAt={openWizardAt} />
  }

  // Determine whether backend supports BYOA (even if not configured yet) vs route unavailable
  const backendSupportsByoa = Boolean(status.available || status.setup?.mode === 'byoa')
  const appConfigured = Boolean(status.setup?.configured && status.setup?.appSlug)
  const resumeStep: WizardStepNumber = status.authenticated ? 7 : appConfigured ? 5 : 1

  return (
    <div className="ghs-panel">
      {status.state === 'locked' && (
        <div className="ghs-callout is-warn" role="status">
          <Lock size={15} aria-hidden="true" />
          <div>
            <strong>Cofre local bloqueado</strong>
            <p>
              Desbloqueie o cofre local para configurar ou ativar a sincronização com o GitHub.
            </p>
          </div>
        </div>
      )}

      {status.error && status.state === 'error' && (
        <div className="ghs-callout is-error" role="alert">
          <AlertTriangle size={15} aria-hidden="true" />
          <div>
            <strong>Não foi possível verificar a sincronização</strong>
            <p>{status.error}</p>
          </div>
        </div>
      )}

      {/* Two main modes: MODO LOCAL vs GITHUB SYNC */}
      <div className="ghs-modes-grid" role="region" aria-label="Modos de sincronização">
        {/* MODO LOCAL */}
        <section className="ghs-mode-card is-active" aria-labelledby="ghs-mode-local-title">
          <div className="ghs-mode-head">
            <div className="ghs-mode-icon">
              <HardDrive size={17} aria-hidden="true" />
            </div>
            <div className="ghs-mode-titles">
              <div className="ghs-mode-title-row">
                <h3 id="ghs-mode-local-title">Modo Local</h3>
                <span className="ghs-active-badge">
                  <Check size={11} aria-hidden="true" />
                  Ativo
                </span>
              </div>
              <p className="ghs-subtitle">
                Funcionamento independente e privado diretamente neste dispositivo.
              </p>
            </div>
          </div>

          <ul className="ghs-mode-list-points">
            <li>
              <CheckCircle2 size={14} aria-hidden="true" />
              <span>Funcionamento independente, sem conta externa</span>
            </li>
            <li>
              <HardDrive size={14} aria-hidden="true" />
              <span>Dados armazenados localmente neste dispositivo</span>
            </li>
            <li>
              <WifiOff size={14} aria-hidden="true" />
              <span>Sem necessidade de conexão com a internet</span>
            </li>
            <li>
              <Check size={14} aria-hidden="true" />
              <span>Ativo por padrão — seus backups locais continuam disponíveis</span>
            </li>
          </ul>
        </section>

        {/* GITHUB SYNC */}
        <section className="ghs-mode-card" aria-labelledby="ghs-mode-github-title">
          <div className="ghs-mode-head">
            <div className="ghs-mode-icon is-accent">
              <Cloud size={17} aria-hidden="true" />
            </div>
            <div className="ghs-mode-titles">
              <div className="ghs-mode-title-row">
                <h3 id="ghs-mode-github-title">GitHub Sync</h3>
                {appConfigured && (
                  <span className="ghs-branch-chip">Em configuração</span>
                )}
              </div>
              <p className="ghs-subtitle">
                Sincronize suas notas usando seu próprio GitHub App e repositório privado.
              </p>
            </div>
          </div>

          <ul className="ghs-mode-list-points">
            <li>
              <Cloud size={14} aria-hidden="true" />
              <span>Sincronização entre dispositivos</span>
            </li>
            <li>
              <Lock size={14} aria-hidden="true" />
              <span>Repositório privado do próprio usuário</span>
            </li>
            <li>
              <History size={14} aria-hidden="true" />
              <span>Histórico de versões mantido no Git</span>
            </li>
            <li>
              <KeyRound size={14} aria-hidden="true" />
              <span>Configuração individual com seu próprio GitHub App</span>
            </li>
          </ul>

          {appConfigured && (
            <p className="ghs-note">
              Aplicativo configurado: <code>{status.setup?.appSlug}</code>
              {status.authenticated && status.username
                ? ` · autenticado como @${status.username}.`
                : ' · pronto para concluir a instalação e seleção de repositório.'}
            </p>
          )}

          {!backendSupportsByoa ? (
            <div className="ghs-wizard-stack">
              <p className="ghs-note">
                O GitHub Sync está disponível apenas no aplicativo local do CatHub. Suas notas e
                backups locais continuam funcionando normalmente.
              </p>
              <div className="ghs-actions">
                <button
                  type="button"
                  className="btn secondary sm"
                  disabled={loading}
                  onClick={() => void refreshStatus()}
                >
                  <RefreshCw size={13} className={loading ? 'spin' : ''} aria-hidden="true" />
                  <span>Verificar novamente</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="ghs-actions">
              <button
                type="button"
                className="btn primary"
                disabled={loading || status.state === 'locked'}
                onClick={() => openWizardAt(1)}
              >
                <span>Configurar GitHub Sync</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>

              {appConfigured && resumeStep > 1 && (
                <button
                  type="button"
                  className="btn secondary"
                  disabled={loading || status.state === 'locked'}
                  onClick={() => openWizardAt(resumeStep)}
                >
                  Continuar de onde parou
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      <div className="ghs-callout">
        <ShieldAlert size={15} aria-hidden="true" />
        <div>
          <strong>Transparência e privacidade</strong>
          <p>
            O GitHub Sync é opcional e gratuito. Um repositório privado limita o acesso à sua conta
            do GitHub, mas não equivale à criptografia de ponta a ponta. Vídeos e arquivos pesados
            permanecem somente neste dispositivo.
          </p>
        </div>
      </div>
    </div>
  )
}
